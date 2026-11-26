import * as cheerio from "cheerio";
import type { gmail_v1 } from "googleapis";
import { findAirlineItineraries, itineraryNodeText } from './airline-itinerary';
import { extractGmailText } from './gmail-message-parser';

const labels = new Set(`wizz air aegean airlines ryanair flight flights number no from to departure arrival airport date time local terminal gate booking reservation reference confirmation code itinerary outbound inbound return departing arriving duration operated by airline passenger passengers traveller travelers name first last surname title adult child infant contact email phone address ticket e-ticket seat baggage allowance checked cabin boarding check in fare class status confirmed cancelled canceled payment total currency reservationfor reservationnumber departuretime arrivaltime iatacode flightnumber REDACTED january february march april may june july august september october november december jan feb mar apr jun jul aug sep oct nov dec monday tuesday wednesday thursday friday saturday sunday mon tue wed thu fri sat sun am pm utc gmt`.split(/\s+/).map(word => word.toLowerCase()));

// A fail-closed vocabulary: unknown prose/names/numbers are removed rather than
// attempting to guess every possible passenger name or personal identifier.
export function redactDiagnosticText(input: string): string {
  const text = input
    .replace(/((?:passenger(?: name)?|travell?er(?: name)?|first name|last name|surname|date of birth|DOB|passport(?: number| expiry)?|nationality|address|phone|telephone|loyalty(?: number)?|frequent flyer(?: number)?)\s*:\s*)[^\r\n]+/gi, '$1REDACTED')
    .replace(/(?:https?:\/\/|mailto:|tel:|www\.)[^\s<>"']+/gi, "REDACTED")
    .replace(/[\p{L}\p{N}.!#$%&'*+/=?^_`{|}~-]+@[\p{L}\p{N}.-]+/gu, "REDACTED")
    .replace(/((?:booking|reservation|confirmation)\s*(?:reference|number|code|id)?|PNR|ticket\s*(?:number|no\.?))\s*[:#-]?\s*[A-Z0-9]{5,}/gi, "$1: REDACTED");
  const safe = /\b(?:20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}(?:T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})?)?|\d{1,2}[-/.]\d{1,2}[-/.]20\d{2}|\d{1,2}\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+20\d{2}|[0-2]?\d:[0-5]\d(?::[0-5]\d)?(?:[+-]\d{2}:\d{2})?|(?:W[469]|A3|FR)\s?\d{1,4})\b/g;
  const redactWords = (value: string) => value.replace(/[\p{L}\p{N}_]+/gu, word => labels.has(word.toLowerCase()) ? word : "REDACTED");
  // Airport codes are retained only in explicitly labelled/parenthesized contexts.
  const airports = /(?:\b(?:From|To|Departure airport|Arrival airport|IATA(?: code)?)\s*:\s*|\()([A-Z]{3})(?=\)|\s|$)/g;
  const spans: { start: number; end: number }[] = [];
  for (const match of text.matchAll(safe)) spans.push({ start: match.index, end: match.index + match[0].length });
  for (const match of text.matchAll(airports)) spans.push({ start: match.index + match[0].length - 3, end: match.index + match[0].length });
  spans.sort((a, b) => a.start - b.start);
  let result = "", cursor = 0;
  for (const span of spans) {
    if (span.start < cursor) continue;
    result += redactWords(text.slice(cursor, span.start)) + text.slice(span.start, span.end);
    cursor = span.end;
  }
  return result + redactWords(text.slice(cursor));
}

const schemaProperties = new Set(['name', 'flightNumber', 'iataCode', 'departureTime', 'arrivalTime', 'reservationNumber', 'reservationStatus', 'reservationFor', 'airline', 'departureAirport', 'arrivalAirport']);

export function redactDiagnosticHtml(html: string, preserveItinerary = false, airline = ''): string {
  const $ = cheerio.load(html);
  const retainedText = new Set<import('domhandler').AnyNode>();
  const retain = (node: import('domhandler').AnyNode) => {
    if (node.type === 'text') retainedText.add(node);
    if ('children' in node) node.children.forEach(retain);
  };
  if (preserveItinerary) for (const segment of findAirlineItineraries($, airline)) {
    $(segment.element).find('tr').each((_, row) => {
      const cells = $(row).children('td').toArray();
      const texts = cells.map(cell => itineraryNodeText($, cell));
      // Aegean: clock on the left, city/airport/full calendar date on the right.
      // Wizz: parallel route columns or parallel dated-time columns.
      const endpoint = /^(?:[01]\d|2[0-3]):[0-5]\d\b/.test(texts[0] ?? '');
      const route = texts.filter(text => /\([A-Z]{3}\)/.test(text)).length === 2;
      const dates = texts.filter(text => /^\d{2}\/\d{2}\/20\d{2}\s+\d{2}:\d{2}$/.test(text)).length === 2;
      const matrixDates = segment.airline === 'aegean' && texts.slice(0, 2).some(text => /\bDate\b|\b20\d{2}\b/i.test(text));
      if (endpoint || route || dates || matrixDates) cells.forEach(retain);
    });
  }
  const textNodes: string[] = [];
  const gather = (node: import("domhandler").AnyNode) => {
    if (node.type === 'text') textNodes.push(node.data);
    if ('children' in node && node.type !== 'script' && node.type !== 'style') node.children.forEach(gather);
  };
  gather($.root()[0]);
  // Labels and reference values often occupy different table cells/elements.
  const references = [...textNodes.join(' ').matchAll(/(?:booking\s+(?:reference|code|number)|reservation\s+(?:number|code|reference)|confirmation\s+(?:number|code)|PNR)\s*[:#-]?\s*([A-Z0-9]{5,12})\b/gi)].map(match => match[1]);
  const removeReferences = (value: string) => {
    for (const reference of references) value = value.replace(new RegExp(`\\b${reference}\\b`, 'gi'), 'REDACTED');
    return value;
  };
  // Remove executable/opaque embedded content. Never retain tracking URLs or CSS.
  $('style, iframe, object, embed, svg, noscript').remove();
  $('script').each((_, element) => {
    const node = $(element);
    if (node.attr('type') !== 'application/ld+json') { node.remove(); return; }
    try {
      const clean = (value: unknown, key = ''): unknown => {
        if (Array.isArray(value)) return value.map(item => clean(item, key));
        if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([name]) => name === '@graph' || name === '@type' || name === '@context' || schemaProperties.has(name)).map(([name, child]) => [name, clean(child, name)]));
        if (typeof value !== 'string') return null;
        if (key === '@context') return 'https://schema.org';
        if (key === '@type') return /^(FlightReservation|Flight|Airport|Airline)$/.test(value) ? value : 'REDACTED';
        if (key === 'iataCode') return /^[A-Z]{3}$/.test(value) ? value : 'REDACTED';
        if (key === 'flightNumber') return /^(?:(?:W[469]|A3|FR)\s*)?\d{1,4}$/.test(value) ? value : 'REDACTED';
        if (key === 'reservationNumber') return 'REDACTED';
        if (key === 'reservationStatus') return /ReservationCancelled$/.test(value) ? 'https://schema.org/ReservationCancelled' : 'REDACTED';
        return redactDiagnosticText(value);
      };
      node.text(JSON.stringify(clean(JSON.parse(node.text()))).replace(/</g, '\\u003c'));
    } catch { node.remove(); }
  });
  // Explicit personal-data microdata can span several text nodes. Clear every
  // leaf while keeping the tag structure, including code-shaped identifiers.
  $('[itemtype$="/Person"], [itemprop="reservationNumber"], [itemprop="ticketNumber"], [itemprop="email"], [itemprop="telephone"], [itemprop="address"]').each((_, element) => {
    const clear = (node: import("domhandler").AnyNode) => {
      if (node.type === 'text' && node.data.trim()) node.data = 'REDACTED';
      if ('attribs' in node) for (const name of Object.keys(node.attribs)) if (!['itemprop', 'itemtype', 'itemscope'].includes(name)) node.attribs[name] = 'REDACTED';
      if ('children' in node) node.children.forEach(clear);
    };
    clear(element);
  });
  $('*').each((_, element) => {
    if (!('attribs' in element)) return;
    const node = $(element);
    const property = node.attr('itemprop');
    for (const [name, value] of Object.entries(element.attribs ?? {})) {
      if (name === 'itemprop' && schemaProperties.has(value)) continue;
      if (name === 'itemtype' && /^https?:\/\/schema\.org\/(FlightReservation|Flight|Airport|Airline)$/.test(value)) continue;
      if (name === 'itemscope' || (name === 'type' && element.name === 'script')) continue;
      if (name === 'content' || name === 'datetime') {
        node.attr(name, property === 'reservationNumber' ? 'REDACTED' : property === 'iataCode' && /^[A-Z]{3}$/.test(value) ? value : property === 'flightNumber' && /^(?:(?:W[469]|A3|FR)\s*)?\d{1,4}$/.test(value) ? value : redactDiagnosticText(value));
      } else node.removeAttr(name);
    }
  });
  const walk = (node: import("domhandler").AnyNode) => {
    if (node.type === 'comment') { $(node).remove(); return; }
    if (node.type === 'text') {
      if (node.parent?.type === 'script') return;
      const value = removeReferences(node.data);
      const property = node.parent && 'attribs' in node.parent ? node.parent.attribs.itemprop : undefined;
      node.data = property === 'iataCode' && /^\s*[A-Z]{3}\s*$/.test(value) ? value
        : property === 'flightNumber' && /^\s*(?:(?:W[469]|A3|FR)\s*)?\d{1,4}\s*$/.test(value) ? value
        : retainedText.has(node) ? redactItineraryField(value) : redactDiagnosticText(value);
    }
    if ('children' in node) [...node.children].forEach(walk);
  };
  walk($.root()[0]);
  return $.html();
}

export type DiagnosticPart = { mimeType: string; text?: string; parts?: DiagnosticPart[] };

// Used only inside narrowly identified route/date cells, never on the full email.
function redactItineraryField(value: string): string {
  return value
    .replace(/(?:https?:\/\/|mailto:|tel:|www\.)[^\s<>"']+/gi, 'REDACTED')
    .replace(/[\p{L}\p{N}.!#$%&'*+/=?^_`{|}~-]+@[\p{L}\p{N}.-]+/gu, 'REDACTED')
    .replace(/\+\d[\d ()-]{7,}|\b\d{10,}\b/g, 'REDACTED')
    .replace(/(?:passenger|name|contact|payment|card|booking reference|PNR|date of birth|DOB|passport|phone|telephone)\s*:[^\r\n]*/gi, 'REDACTED')
    .replace(/(?:€|£|\$)\s*\d[\d.,]*|\b(?:EUR|USD|GBP)\s*\d[\d.,]*/g, 'REDACTED');
}

export function createDiagnosticFixture(payload: gmail_v1.Schema$MessagePart | undefined, airline: 'wizz' | 'aegean', personalValues: string[] = [], options: { itineraryOnly?: boolean } = {}) {
  let itineraryTables = 0;
  const removeKnownValues = (text: string) => {
    for (const value of personalValues.flatMap(value => [value, ...value.split(/\s+/)]).filter(value => value.length >= 2).sort((a, b) => b.length - a.length)) {
      text = text.replace(new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu'), 'REDACTED');
    }
    return text;
  };
  const sanitize = (part: gmail_v1.Schema$MessagePart): DiagnosticPart => {
    const mimeType = /^(?:text\/(?:html|plain)|multipart\/(?:alternative|mixed|related))$/.test(part.mimeType ?? '') ? part.mimeType! : 'application/octet-stream';
    const text = part.body?.data && ['text/plain', 'text/html'].includes(mimeType) ? Buffer.from(part.body.data, 'base64url').toString('utf8') : null;
    const html = mimeType === 'text/html' || (text !== null && /<!doctype|<(?:html|table|div)\b/i.test(text));
    let source = text;
    if (html && text !== null && options.itineraryOnly) {
      const $ = cheerio.load(text);
      const segments = findAirlineItineraries($, airline);
      itineraryTables += segments.length;
      // Omit the passenger, booking, contact and payment sections entirely.
      source = segments.length ? segments.map(segment => $.html(segment.element)).join('\n') : text;
    }
    const redacted = source === null ? null : html ? redactDiagnosticHtml(source, !!options.itineraryOnly, airline) : redactDiagnosticText(source);
    return { mimeType, ...(redacted !== null ? { text: removeKnownValues(redacted) } : {}), ...(part.parts?.length ? { parts: part.parts.map(sanitize) } : {}) };
  };
  const sanitized = sanitize(payload ?? {});
  const reviewParts = (part: DiagnosticPart): string[] => [ ...(part.text ? [extractGmailText(diagnosticPayload(part))] : []), ...(part.parts ?? []).flatMap(reviewParts) ];
  return { version: options.itineraryOnly ? 2 : 1, airline, redaction: options.itineraryOnly ? 'itinerary-scoped-v2; manually review before saving' : 'allowlisted-v1; manually review before saving', itineraryTables, reviewText: reviewParts(sanitized).join('\n\n'), payload: sanitized };
}

export function diagnosticPayload(part: DiagnosticPart): gmail_v1.Schema$MessagePart {
  return { mimeType: part.mimeType, ...(part.text !== undefined ? { body: { data: Buffer.from(part.text).toString('base64url') } } : {}), ...(part.parts ? { parts: part.parts.map(diagnosticPayload) } : {}) };
}

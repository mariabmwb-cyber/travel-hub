import * as cheerio from 'cheerio';
import type { gmail_v1 } from 'googleapis';
import { extractGmailText } from './gmail-message-parser';
import { calendarDate, emptyAccommodation, type AccommodationDraft } from './accommodation';

const months = ['january|enero|januar', 'february|febrero|februar', 'march|marzo|märz|maerz', 'april|abril', 'may|mayo|mai', 'june|junio|juni', 'july|julio|juli', 'august|agosto', 'september|septiembre|sept', 'october|octubre|oktober', 'november|noviembre', 'december|diciembre|dezember'];
export function parseHotelDate(raw: string): string {
  let candidate = raw.match(/\b(20\d{2})-(\d{2})-(\d{2})(?=T|\b)/);
  let date = candidate ? `${candidate[1]}-${candidate[2]}-${candidate[3]}` : '';
  if (!date) {
    candidate = raw.match(/\b(\d{1,2})([./])(\d{1,2})\2(20\d{2})\b/);
    if (candidate && candidate[2] === '/' && Number(candidate[1]) <= 12 && Number(candidate[3]) <= 12) candidate = null;
    if (candidate) { const us = candidate[2] === '/' && Number(candidate[3]) > 12; date = `${candidate[4]}-${(us ? candidate[1] : candidate[3]).padStart(2, '0')}-${(us ? candidate[3] : candidate[1]).padStart(2, '0')}`; }
  }
  if (!date) for (let index = 0; index < months.length; index++) {
    const match = raw.match(new RegExp(`\\b(\\d{1,2})[.,]?\\s+(?:de\\s+)?(?:${months[index]})[.,]?\\s+(?:de\\s+)?(20\\d{2})`, 'i'));
    const reverse = raw.match(new RegExp(`(?:${months[index]})\\s+(\\d{1,2}),?\\s+(20\\d{2})`, 'i'));
    const found = match ?? reverse;
    if (found) { date = `${found[2]}-${String(index + 1).padStart(2, '0')}-${found[1].padStart(2, '0')}`; break; }
  }
  return calendarDate(date) ? date : '';
}
export function parseTotalPrice(raw: string): { totalPrice: string; currency: string } {
  const currency = raw.match(/\b(EUR|GBP|USD|CHF|PLN|CZK|SEK|NOK|DKK|HUF|AUD|CAD)\b/i)?.[1]?.toUpperCase() ?? (raw.includes('€') ? 'EUR' : raw.includes('£') ? 'GBP' : '');
  // An unqualified "$" is ambiguous; never assume USD.
  const amount = raw.match(/\d[\d., \u00a0]*/)?.[0]?.trim();
  if (!currency || !amount) return { totalPrice: '', currency: '' };
  let clean = amount.replace(/[ \u00a0]/g, '');
  if (/[.,]\d{2}$/.test(clean)) clean = clean.slice(0, -3).replace(/[.,]/g, '') + '.' + clean.slice(-2);
  else if (/^\d{1,3}(?:[.,]\d{3})+$/.test(clean)) clean = clean.replace(/[.,]/g, '');
  if (!/^\d+(?:\.\d{2})?$/.test(clean)) return { totalPrice: '', currency: '' };
  return { totalPrice: clean, currency };
}
type Obj = Record<string, unknown>;
const object = (value: unknown): Obj => value && typeof value === 'object' && !Array.isArray(value) ? value as Obj : {};
const text = (value: unknown): string => typeof value === 'string' || typeof value === 'number' ? String(value).trim().slice(0, 300) : '';
export function extractAccommodationBookings(payload: gmail_v1.Schema$MessagePart | undefined, context: { from: string; subject: string }): AccommodationDraft[] {
  const html: string[] = [];
  const visit = (part: gmail_v1.Schema$MessagePart | undefined) => { if (!part) return; if (part.body?.data && /^text\/(html|plain)$/.test(part.mimeType ?? '')) html.push(Buffer.from(part.body.data, 'base64url').toString('utf8')); part.parts?.forEach(visit); };
  visit(payload);
  const source = extractGmailText(payload), lines = source.split('\n').map(line => line.trim()).filter(Boolean);
  const provider = /booking\.com/i.test(`${context.from} ${context.subject}`) ? 'Booking.com' : /(?:@|\b)hrs(?:\.|\b)/i.test(`${context.from} ${context.subject}`) ? 'HRS' : '';
  const structured: AccommodationDraft[] = [];
  const consume = (raw: unknown) => {
    if (Array.isArray(raw)) { raw.forEach(consume); return; }
    const node = object(raw);
    const types = Array.isArray(node['@type']) ? node['@type'] : [node['@type']];
    if (types.some(type => /^(?:https?:\/\/schema.org\/)?LodgingReservation$/.test(String(type)))) {
      const hotel = object(node.reservationFor), address = object(hotel.address), draft = emptyAccommodation();
      draft.propertyName = text(hotel.name); draft.address = typeof hotel.address === 'string' ? text(hotel.address) : [address.streetAddress, address.postalCode, address.addressLocality, address.addressCountry].map(text).filter(Boolean).join(', ');
      draft.city = text(address.addressLocality); draft.provider = provider || text(object(node.provider).name);
      draft.checkInDate = parseHotelDate(text(node.checkinTime ?? node.checkinDate)); draft.checkOutDate = parseHotelDate(text(node.checkoutTime ?? node.checkoutDate));
      draft.checkInTime = text(node.checkinTime).match(/T(\d{2}:\d{2})/)?.[1] ?? ''; draft.checkOutTime = text(node.checkoutTime).match(/T(\d{2}:\d{2})/)?.[1] ?? '';
      draft.confirmationNumber = text(node.reservationId ?? node.reservationNumber);
      const price = text(node.totalPrice), currency = text(node.priceCurrency);
      if (price && currency) Object.assign(draft, parseTotalPrice(`${currency} ${price}`));
      structured.push(draft);
    }
    // Only walk object metadata, never arbitrary strings as code.
    for (const child of Object.values(node)) if (child && typeof child === 'object') consume(child);
  };
  for (const part of html) {
    const $ = cheerio.load(part);
    $('script[type="application/ld+json"]').each((_, element) => { try { consume(JSON.parse($(element).text())); } catch { /* Malformed metadata falls back to labelled fields. */ } });
    $('[itemtype$="/LodgingReservation"]').each((_, element) => {
      const root = $(element), prop = (name: string) => { const field = root.find(`[itemprop="${name}"]`).first(); return field.attr('content') ?? field.attr('datetime') ?? field.text(); };
      consume({ '@type': 'LodgingReservation', reservationFor: { name: root.find('[itemprop="reservationFor"] [itemprop="name"]').first().attr('content') ?? root.find('[itemprop="reservationFor"] [itemprop="name"]').first().text() }, checkinTime: prop('checkinTime'), checkoutTime: prop('checkoutTime'), reservationId: prop('reservationId'), totalPrice: prop('totalPrice'), priceCurrency: prop('priceCurrency') });
    });
  }
  const field = (labels: string): string => {
    const regex = new RegExp(`^(?:${labels})(?=\\s|:|：|$)\\s*(?::|：|\\s[-–]\\s)?\\s*(.*)$`, 'i');
    for (let index = 0; index < lines.length; index++) {
      const match = lines[index].match(regex);
      if (match) return (match[1] || lines[index + 1] || '').slice(0, 300);
    }
    return '';
  };
  const draft = emptyAccommodation(); draft.provider = provider;
  draft.propertyName = field('property name|hotel name|accommodation|property|hotel|alojamiento|nombre del (?:hotel|alojamiento)|unterkunft|hotelname');
  if (/^(?:car rentals?|car hire|rent a car|alquiler de coches|mietwagen|hotels?|accommodation|manage (?:your )?booking|flights?)(?:\s*[>»→].*)?$/i.test(draft.propertyName)) draft.propertyName = '';
  draft.city = field('city|ciudad|stadt|ort'); draft.address = field('address|direcci[oó]n|adresse|anschrift');
  const checkIn = field('check[ -]?in(?: date)?|arrival(?: date)?|fecha de entrada|entrada|llegada|anreise(?:datum)?');
  const checkOut = field('check[ -]?out(?: date)?|departure(?: date)?|fecha de salida|salida|abreise(?:datum)?');
  draft.checkInDate = parseHotelDate(checkIn); draft.checkOutDate = parseHotelDate(checkOut);
  const time = (raw: string) => raw.match(/\b((?:[01]?\d|2[0-3]):[0-5]\d)\b/)?.[1]?.padStart(5, '0') ?? '';
  draft.checkInTime = time(field('check[ -]?in time|hora de entrada|anreisezeit') || checkIn); draft.checkOutTime = time(field('check[ -]?out time|hora de salida|abreisezeit') || checkOut);
  draft.confirmationNumber = field('confirmation (?:number|code)|booking (?:number|reference)|reservation (?:number|id)|n[uú]mero de (?:confirmaci[oó]n|reserva)|buchungsnummer|best[aä]tigungsnummer|reservierungsnummer');
  const total = field('total(?: booking)?(?: price| cost| amount)?|grand total|precio total|importe total|gesamtpreis|gesamtbetrag');
  if (!/per night|por noche|pro nacht|deposit|dep[oó]sito|anzahlung|tax(?:es)? only|outstanding balance|amount due/i.test(total) && !/^(?:due|tax(?:es)?|impuestos|steuern|geb[uü]hren)\b/i.test(total)) Object.assign(draft, parseTotalPrice(total));
  const cancellation = field('free cancellation|cancelaci[oó]n gratuita|kostenlose stornierung');
  if (cancellation) { draft.cancellationTerms = cancellation; const date = parseHotelDate(cancellation); if (date) draft.freeCancellationDeadline = date + (time(cancellation) ? `T${time(cancellation)}` : ''); }
  if (!draft.propertyName) draft.propertyName = context.subject.match(/(?:booking (?:at|for)|reservation (?:at|for)|reserva en|buchung (?:im|bei))\s+(.+?)(?:\s[-–|]|$)/i)?.[1]?.slice(0, 300) ?? '';
  if (structured.length) return structured.map(value => Object.fromEntries(Object.entries(value).map(([key, item]) => [key, item || draft[key as keyof AccommodationDraft]])) as AccommodationDraft);
  const lodgingContext = /hotel|accommodation|lodging|alojamiento|unterkunft|booking\.com|\bhrs\b/i.test(`${context.from} ${context.subject} ${source}`);
  if (/ryanair|wizzair|aegeanair/i.test(context.from) && !/check[ -]?(?:in|out)|anreise|abreise|fecha de (?:entrada|salida)/i.test(source)) return [];
  // Flight confirmations often contain hotel advertisements. Generic arrival /
  // departure labels alone are not evidence of a stay.
  const stayEvidence = !!draft.propertyName || /check[ -]?(?:in|out)|fecha de (?:entrada|salida)|anreise|abreise/i.test(source);
  return lodgingContext && stayEvidence && (draft.propertyName || draft.checkInDate || draft.checkOutDate) ? [draft] : [];
}

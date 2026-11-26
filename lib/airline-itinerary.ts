import type * as cheerio from 'cheerio';
import type { AnyNode } from 'domhandler';

export function itineraryText(value: string): string {
  return value.replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\s+/g, ' ').trim();
}

export function itineraryNodeText($: cheerio.CheerioAPI, node: AnyNode): string {
  const parts: string[] = [];
  const walk = (current: AnyNode) => {
    if (current.type === 'text') parts.push(current.data);
    if ('children' in current && current.type !== 'script' && current.type !== 'style') current.children.forEach(walk);
  };
  walk(node);
  return itineraryText(parts.join(' '));
}

export function findAirlineItineraries($: cheerio.CheerioAPI, context = '') {
  const aegeanContext = /aegean|aegeanair/i.test(context + ' ' + $.root().text());
  const candidates: { element: AnyNode; flightNumber: string; airline: 'wizz' | 'aegean' }[] = [];
  $('table').each((_, element) => {
    const text = itineraryNodeText($, element);
    const wizz = [...text.matchAll(/Flight\s*(?:Number|No\.?)\s*:\s*(W[469]\s*\d{1,4})\b/gi)];
    const aegean = aegeanContext || /\bFlight\b/i.test(text) ? [...text.matchAll(/\b(A3\s*\d{3,4})\b/gi)] : [];
    const numbers = [...new Set((wizz.length ? wizz : aegean).map(match => match[1].replace(/\s/g, '').toUpperCase()))];
    if (numbers.length !== 1) return;
    const times = text.match(/\b(?:[01]\d|2[0-3]):[0-5]\d\b/g) ?? [];
    if (!wizz.length && times.length < 2) return;
    candidates.push({ element, flightNumber: numbers[0], airline: wizz.length ? 'wizz' : 'aegean' });
  });
  // Prefer the innermost segment table; outer containers include repeated footers.
  return candidates.filter(candidate => !candidates.some(other => other.element !== candidate.element && $(other.element).parents('table').toArray().some(parent => parent === candidate.element)));
}

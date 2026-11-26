
import * as cheerio from "cheerio";
import type { gmail_v1 } from "googleapis";
import { extractGmailText } from "./gmail-message-parser";
import { findAirlineItineraries, itineraryNodeText } from './airline-itinerary';

export type FlightBooking = {
  airline: string | null;
  flightNumber: string | null;
  departureAirport: string | null;
  arrivalAirport: string | null;
  departureTime: string | null;
  arrivalTime: string | null;
  reservationNumber: string | null;
  cancelled?: boolean;
  departureLocalTime?: string | null;
  arrivalLocalTime?: string | null;
};

function decodeBase64Url(data: string): string {
  return Buffer.from(data, "base64url").toString("utf-8");
}

function extractHtmlParts(
  part: gmail_v1.Schema$MessagePart | undefined
): string[] {
  if (!part) return [];

  const results: string[] = [];

  if (
    (part.mimeType === "text/html" ||
      part.mimeType === "text/plain") &&
    part.body?.data
  ) {
    const decoded = decodeBase64Url(part.body.data);

    if (part.mimeType === "text/html" || /<(?:html|table|div|span)\b|<!doctype html/i.test(decoded)) {
      results.push(decoded);
    }
  }

  for (const child of part.parts ?? []) {
    results.push(...extractHtmlParts(child));
  }

  return results;
}

export function extractFlightBookings(
  payload: gmail_v1.Schema$MessagePart | undefined,
  context: { from?: string; subject?: string } = {}
): FlightBooking[] {
  const htmlParts = extractHtmlParts(payload);
  const bookings: FlightBooking[] = [];

  for (const html of htmlParts) {
    const $ = cheerio.load(html);
    bookings.push(...parseAirlineTables($, `${context.from ?? ''} ${context.subject ?? ''}`));

    $('script[type="application/ld+json"]').each((_, element) => {
      try {
        const visit = (value: unknown): void => {
          if (!value || typeof value !== "object") return;
          if (Array.isArray(value)) { value.forEach(visit); return; }
          const item = value as Record<string, unknown>;
          const types = Array.isArray(item["@type"]) ? item["@type"] : [item["@type"]];
          if (types.some(type => typeof type === "string" && /(?:^|\/)FlightReservation$/.test(type))) {
            const flights = Array.isArray(item.reservationFor) ? item.reservationFor : [item.reservationFor];
            const string = (v: unknown): string | null => typeof v === "string" && v.trim() ? v.trim() : null;
            const record = (v: unknown): Record<string, unknown> => v && typeof v === "object" ? v as Record<string, unknown> : {};
            for (const raw of flights) {
              const flight = record(raw);
              if (!Object.keys(flight).length) continue;
              bookings.push({ airline: string(record(flight.airline).name), flightNumber: string(flight.flightNumber),
                departureAirport: string(record(flight.departureAirport).iataCode) ?? string(record(flight.departureAirport).name),
                arrivalAirport: string(record(flight.arrivalAirport).iataCode) ?? string(record(flight.arrivalAirport).name),
                departureTime: string(flight.departureTime), arrivalTime: string(flight.arrivalTime),
                reservationNumber: string(item.reservationNumber), cancelled: /ReservationCancelled/.test(string(item.reservationStatus) ?? "") });
            }
          }
          Object.values(item).forEach(visit);
        };
        visit(JSON.parse($(element).text()));
      } catch { /* Invalid metadata is left for manual email inspection. */ }
    });

    $('[itemtype*="schema.org/FlightReservation"]').each(
      (_, reservation) => {
        const root = $(reservation);

        function property(
          name: string,
          scope = root
        ): string | null {
          const element = scope.find(
            `[itemprop="${name}"]`
          ).first();

          const value =
            element.attr("content") ??
            element.attr("datetime") ??
            element.text().trim();

          return value || null;
        }

        const flight = root
          .find('[itemtype*="schema.org/Flight"]')
          .first();

        bookings.push({
          airline: property("name", flight.find(
            '[itemtype*="schema.org/Airline"]'
          ).first()),
          flightNumber: property("flightNumber", flight),
          departureAirport: property(
            "iataCode",
            flight.find(
              '[itemprop="departureAirport"]'
            ).first()
          ),
          arrivalAirport:
  property(
    "iataCode",
    flight.find('[itemprop="arrivalAirport"]').first()
  ) ||
  property(
    "name",
    flight.find('[itemprop="arrivalAirport"]').first()
  ),
          departureTime: property("departureTime", flight),
          arrivalTime: property("arrivalTime", flight),
          reservationNumber: property("reservationNumber"),
          cancelled: /ReservationCancelled/i.test(property("reservationStatus") ?? ""),
        });
      }
    );
  }

  if (!bookings.length) bookings.push(...parseLabelledFlights(extractGmailText(payload)));
  const cancelled = isCancellation(extractGmailText(payload));
  return bookings.map(booking => ({ ...booking, reservationNumber: booking.reservationNumber === 'REDACTED' ? null : booking.reservationNumber, cancelled: booking.cancelled || cancelled })).filter(
  (booking, index, all) =>
    index ===
    all.findIndex(
      (other) =>
        other.flightNumber === booking.flightNumber &&
        other.departureTime === booking.departureTime &&
        other.departureAirport === booking.departureAirport &&
        other.arrivalAirport === booking.arrivalAirport
        && other.departureLocalTime === booking.departureLocalTime
        && other.arrivalLocalTime === booking.arrivalLocalTime
    )
);
}

// These small nested itinerary tables are present in the reviewed real diagnostics.
// Never scan an enclosing email/footer table for dates belonging to a segment.
function parseAirlineTables($: cheerio.CheerioAPI, context: string): FlightBooking[] {
  const result: FlightBooking[] = [];
  for (const segment of findAirlineItineraries($, context)) {
    const table = $(segment.element);
    const wizz = segment.airline === 'wizz';
    const aegean = !wizz;
    const cells = table.find('td').filter((_, cell) => !$(cell).find('td').length).map((_, cell) => itineraryNodeText($, cell)).get();
    const airports = cells.flatMap(cell => [...cell.matchAll(/\(([A-Z]{3})\)/g)].map(match => match[1]));
    const dateRows = table.find('tr').toArray().map(row => $(row).children('td').toArray().map(cell => itineraryNodeText($, cell)))
      .filter(row => row.length >= 2 && row.some(cell => parseWizzTableTime(cell) !== null));
    const dateRow = dateRows.length === 1 ? dateRows[0] : null;
    const clocks = cells.filter(cell => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(cell));
    const ownRows = table.find('tr').toArray().filter(row => $(row).closest('table')[0] === table[0]);
    const matrixRows = ownRows.map(row => $(row).children('td,th').toArray().map(cell => itineraryNodeText($, cell)));
    const matrix = matrixRows.find(row => row.length >= 3 && /^(?:[01]\d|2[0-3]):[0-5]\d\b/.test(row[0]) && /^(?:[01]\d|2[0-3]):[0-5]\d\b/.test(row[1]) && row[2].replace(/\s/g, '').includes(segment.flightNumber));
    const matrixEndpoints = matrix ? [0, 1].map(column => {
      const clock = matrix[column].match(/^((?:[01]\d|2[0-3]):[0-5]\d)/)![1];
      const airport = matrix[column].match(/^\d{2}:\d{2}\s+\(?([A-Z]{3})\)?\b/)?.[1] ?? null;
      const dates = [...new Set(matrixRows.flatMap(row => parseCalendarDate(row[column] ?? '') ?? []))];
      return { clock, airport, timestamp: dates.length === 1 ? `${dates[0]}T${clock}` : null };
    }) : null;
    const endpoints = matrixEndpoints ?? table.find('tr').toArray().flatMap(row => {
      const columns = $(row).children('td').toArray().map(cell => itineraryNodeText($, cell));
      const clock = columns[0]?.match(/^((?:[01]\d|2[0-3]):[0-5]\d)\b/)?.[1];
      if (!clock || columns.length < 2) return [];
      const details = columns.slice(1).join(' ');
      const code = [...details.matchAll(/\b([A-Z]{3})\b/g)].map(match => match[1]).filter(code => !['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN', 'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC', 'UTC', 'GMT', 'EUR', 'USD'].includes(code));
      const airport = details.match(/\(([A-Z]{3})\)/)?.[1] ?? (code.length === 1 ? code[0] : null);
      const date = parseCalendarDate(details);
      return [{ clock, airport, timestamp: date ? `${date}T${clock}` : null }];
    });
    const endpointsKnown = endpoints.length === 2;
    result.push({ airline: wizz ? 'Wizz Air' : 'Aegean Airlines', flightNumber: segment.flightNumber,
      departureAirport: aegean && endpointsKnown ? endpoints[0].airport : airports.length === 2 ? airports[0] : null, arrivalAirport: aegean && endpointsKnown ? endpoints[1].airport : airports.length === 2 ? airports[1] : null,
      departureTime: aegean && endpointsKnown ? endpoints[0].timestamp : wizz && dateRow ? parseWizzTableTime(dateRow[0]) : null, arrivalTime: aegean && endpointsKnown ? endpoints[1].timestamp : wizz && dateRow ? parseWizzTableTime(dateRow[dateRow.length - 1]) : null,
      departureLocalTime: aegean && endpointsKnown ? endpoints[0].clock : aegean && clocks.length === 2 ? clocks[0] : null, arrivalLocalTime: aegean && endpointsKnown ? endpoints[1].clock : aegean && clocks.length === 2 ? clocks[1] : null,
      reservationNumber: null });
  }
  return result;
}

function parseCalendarDate(value: string): string | null {
  const iso = value.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  const numeric = value.match(/\b(\d{1,2})[/.](\d{1,2})[/.](20\d{2})\b/);
  const named = value.match(/\b(\d{1,2})\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s*,?\s*(20\d{2})\b/i);
  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const date = iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : numeric ? `${numeric[3]}-${numeric[2].padStart(2, '0')}-${numeric[1].padStart(2, '0')}` : named ? `${named[3]}-${String(months.indexOf(named[2].slice(0, 3).toLowerCase()) + 1).padStart(2, '0')}-${named[1].padStart(2, '0')}` : null;
  if (!date) return null;
  const parsed = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === date ? date : null;
}

function parseWizzTableTime(value: string): string | null {
  const match = value.match(/^(\d{2})\/(\d{2})\/(20\d{2})\s+((?:[01]\d|2[0-3]):[0-5]\d)$/);
  if (!match) return null;
  const date = `${match[3]}-${match[2]}-${match[1]}`;
  const parsed = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === date ? `${date}T${match[4]}` : null;
}

export function isCancellation(text: string): boolean {
  return /\b(?:flight|booking|reservation)\s+(?:(?:has|have)\s+been\s+|is\s+|was\s+)?cancell?ed\b|\bcancellation\s+(?:confirmation|notice)\b|schema.org\/ReservationCancelled/i.test(text);
}

// Only explicit labels are interpreted. Ambiguous dates and missing arrival dates stay null.
function labelledTimestamp(text: string, label: string): string | null {
  const match = text.match(new RegExp(`${label}(?:\\s+(?:date(?: and time)?|time))?\\s*:\\s*(20\\d{2}-\\d{2}-\\d{2})[ T]+([0-2]\\d:[0-5]\\d)(?::[0-5]\\d)?(Z|[+-]\\d{2}:\\d{2})?`, "i"));
  if (!match || Number(match[2].slice(0, 2)) > 23) return null;
  const date = new Date(`${match[1]}T00:00:00Z`);
  if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== match[1]) return null;
  return `${match[1]}T${match[2]}${match[3] ?? ""}`;
}

export function parseLabelledFlights(text: string): FlightBooking[] {
  const airline = /\bwizz\s*air\b/i.test(text) ? "Wizz Air" : /\baegean\b/i.test(text) ? "Aegean Airlines" : /\bryanair\b/i.test(text) ? "Ryanair" : null;
  if (!airline) return [];
  const reference = text.match(/(?:booking reference|reservation (?:number|code)|confirmation (?:number|code))\s*:\s*([A-Z0-9]{5,10})\b/i)?.[1] ?? null;
  const blocks = text.split(/(?=\bFlight\s*(?:number|no\.?)?\s*:\s*(?:W[469]|A3|FR)\s*\d)/i);
  return blocks.flatMap(block => {
    const number = block.match(/\bFlight\s*(?:number|no\.?)?\s*:\s*((?:W[469]|A3|FR)\s*\d{1,4})\b/i)?.[1];
    if (!number) return [];
    const airport = (label: string) => block.match(new RegExp(`(?:${label})\\s*:\\s*(?:[^\\n()]*\\()?([A-Z]{3})\\)?(?:\\s|$)`))?.[1] ?? null;
    return [{ airline, flightNumber: number.replace(/\s/g, "").toUpperCase(), departureAirport: airport("From|Departure airport"), arrivalAirport: airport("To|Arrival airport"), departureTime: labelledTimestamp(block, "Departure"), arrivalTime: labelledTimestamp(block, "Arrival"), reservationNumber: reference }];
  });
}

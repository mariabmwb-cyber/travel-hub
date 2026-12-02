import { calendarDate, legacyHotelDate, type AccommodationDetails } from './accommodation';
import { airportTimeZone, flightDisplayParts, resolveFlightTime } from './flight-times';
import { persistedFlight } from './gmail-import-status';
import { readItineraryBooking } from './itinerary-booking';

export type PlannerTrip = { id: string; destination: string; country: string; dates: string; start_date?: string | null; end_date?: string | null; status: string; emoji?: string; details: string; transport_not_needed: boolean; accommodation_not_needed: boolean };
export type PlannerBooking = { id: string; booking_type: string; title: string; status: string; provider: string | null; confirmation_number: string | null; start_at: string | null; end_at: string | null; departure_location: string | null; arrival_location: string | null; location: string | null; price: number | null; currency: string | null; notes: string | null; source_url: string | null; source_type: string; source_item_id: string | null; accommodation_details?: AccommodationDetails | null };
export type PlannerEvent = { id: string; title: string; event_date: string | null; start_time: string | null; end_time: string | null; location: string | null; notes: string | null; url: string | null };
export const todayCalendar = () => { const date = new Date(); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; };
const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function dateParts(day: string, month: string, year: string) {
  const fullMonths = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const token = month.toLowerCase();
  const index = fullMonths.includes(token) ? fullMonths.indexOf(token) : token === 'sept' ? 8 : months.indexOf(token);
  const value = `${year}-${String(index + 1).padStart(2, '0')}-${day.padStart(2, '0')}`;
  return index >= 0 && calendarDate(value) ? value : null;
}
/** Read-only interpretation. Never writes derived dates/status back to Supabase. */
export function tripCalendarRange(trip: Pick<PlannerTrip, 'dates' | 'start_date' | 'end_date'>): { start: string; end: string } | null {
  const label = trip.dates.trim();
  if (/tentative|confirm|tbc|tbd|flexible|not decided|maybe|around|approx/i.test(label)) return null;
  const iso = label.match(/\b20\d{2}-\d{2}-\d{2}\b/g);
  let start: string | null = null, end: string | null = null;
  if (iso?.length && iso.length <= 2) { start = iso[0]; end = iso[1] ?? iso[0]; }
  else {
    const full = label.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(20\d{2})\s*[–—-]\s*(\d{1,2})\s+([A-Za-z]+)\s+(20\d{2})$/);
    const range = label.match(/^(\d{1,2})\s*(?:([A-Za-z]+)\s*)?[–—-]\s*(\d{1,2})\s+([A-Za-z]+)\s+(20\d{2})$/);
    const single = label.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(20\d{2})$/);
    if (full) { start = dateParts(full[1], full[2], full[3]); end = dateParts(full[4], full[5], full[6]); }
    else if (range) { start = dateParts(range[1], range[2] ?? range[4], range[5]); end = dateParts(range[3], range[4], range[5]); }
    else if (single) { start = end = dateParts(single[1], single[2], single[3]); }
    else if (!label) { start = trip.start_date ?? null; end = trip.end_date ?? null; }
  }
  return start && end && calendarDate(start) && calendarDate(end) && end >= start ? { start, end } : null;
}
export function tripStatus(trip: PlannerTrip, today = todayCalendar()): 'upcoming' | 'in_progress' | 'past' {
  const range = tripCalendarRange(trip);
  return range ? range.end < today ? 'past' : range.start > today ? 'upcoming' : 'in_progress' : trip.status === 'past' ? 'past' : 'upcoming';
}
export const statusLabel = (value: string) => value === 'in_progress' ? 'In progress' : value.replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase());
export function calendarLabel(value: string | null, long = false): string {
  return value && calendarDate(value) ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: long ? 'long' : 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${value}T12:00Z`)) : 'Date to be confirmed';
}
export function tripDateLabel(trip: PlannerTrip): string {
  const range = tripCalendarRange(trip);
  if (!range) return trip.dates || 'Dates to be confirmed';
  return range.start === range.end ? calendarLabel(range.start) : `${calendarLabel(range.start)} – ${calendarLabel(range.end)}`;
}
export function tripCountdown(trip: Pick<PlannerTrip, 'dates' | 'start_date' | 'end_date'>, today = todayCalendar()): string | null {
  const range = tripCalendarRange(trip);
  if (!range || !calendarDate(today)) return null;
  const days = Math.round((Date.parse(`${range.start}T12:00Z`) - Date.parse(`${today}T12:00Z`)) / 86400000);
  return days > 0 ? days === 1 ? 'Tomorrow' : `In ${days} days` : null;
}
export function tripDateWarning(trip: Pick<PlannerTrip, 'dates' | 'start_date' | 'end_date'> | undefined, dates: (string | null | undefined)[]): string | null {
  const range = trip && tripCalendarRange(trip);
  return range && dates.some(date => date && calendarDate(date) && (date < range.start || date > range.end)) ? 'This booking falls outside your trip dates. You can still save it; your trip dates will stay unchanged.' : null;
}
export function itineraryDateLabel(date: string | null) {
  return date && calendarDate(date) ? new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T12:00Z`)) : 'Date to be confirmed';
}
export function airportLabel(code: string | null): string {
  const names: Record<string, string> = { BCN: 'Barcelona', MAD: 'Madrid', ATH: 'Athens', SKG: 'Thessaloniki', MXP: 'Milan Malpensa', BGY: 'Milan Bergamo', FCO: 'Rome Fiumicino', LHR: 'London Heathrow', LTN: 'London Luton', STN: 'London Stansted', DUB: 'Dublin', BUD: 'Budapest', VLC: 'Valencia', AGP: 'Málaga', ALC: 'Alicante', PMI: 'Palma de Mallorca', LPA: 'Gran Canaria', TFS: 'Tenerife South', HER: 'Heraklion', CHQ: 'Chania', RHO: 'Rhodes', CFU: 'Corfu', JTR: 'Santorini', JMK: 'Mykonos' };
  const name = names[code?.toUpperCase() ?? ''];
  return name ? `${name} (${code!.toUpperCase()})` : code || '';
}
export function countryCode(country: string): string | null {
  const flag = destinationFlag(country);
  const letters = [...flag];
  return letters.length === 2 && letters.every(letter => letter.codePointAt(0)! >= 127462 && letter.codePointAt(0)! <= 127487) ? letters.map(letter => String.fromCharCode(letter.codePointAt(0)! - 127397)).join('') : null;
}
export function chronologicalTrips<T extends PlannerTrip>(trips: T[], today = todayCalendar()): T[] {
  const rank = (trip: T) => tripStatus(trip, today) === 'in_progress' ? 0 : tripStatus(trip, today) === 'upcoming' ? 1 : 2;
  return [...trips].sort((a, b) => rank(a) - rank(b) || (tripCalendarRange(a)?.start ?? '9999').localeCompare(tripCalendarRange(b)?.start ?? '9999') || a.destination.localeCompare(b.destination));
}
export function destinationFlag(country: string): string {
  const codes: Record<string, string> = { italy: 'IT', italia: 'IT', spain: 'ES', españa: 'ES', greece: 'GR', germany: 'DE', deutschland: 'DE', france: 'FR', portugal: 'PT', austria: 'AT', switzerland: 'CH', netherlands: 'NL', belgium: 'BE', poland: 'PL', 'united kingdom': 'GB', uk: 'GB', 'united states': 'US', usa: 'US', ireland: 'IE', hungary: 'HU', czechia: 'CZ', croatia: 'HR', turkey: 'TR', japan: 'JP', thailand: 'TH' };
  const code = /^[A-Z]{2}$/.test(country) ? country : codes[country.trim().toLowerCase()];
  return code ? [...code].map(letter => String.fromCodePoint(letter.charCodeAt(0) + 127397)).join('') : '↗';
}
export { visibleBookingNotes, mergeBookingNotes } from './booking-notes';
export function flightLocalParts(booking: PlannerBooking, endpoint: 'departure' | 'arrival') {
  return flightDisplayParts(endpoint === 'departure' ? booking.start_at : booking.end_at, endpoint === 'departure' ? booking.departure_location : booking.arrival_location);
}
export function editedFlightTime(original: PlannerBooking | undefined, value: string, airport: string, endpoint: 'departure' | 'arrival') {
  const parts = original ? flightLocalParts(original, endpoint) : null;
  const originalAirport = original ? endpoint === 'departure' ? original.departure_location : original.arrival_location : null;
  const unchanged = !!original && airport === (originalAirport ?? '') && value === (parts ? `${parts.date}T${parts.time}` : '');
  return unchanged ? { utc: endpoint === 'departure' ? original!.start_at : original!.end_at, timeZone: airportTimeZone(airport), reason: null, unchanged: true } : { ...resolveFlightTime(value || null, airport), unchanged: false };
}
export function flightTimeWarnings(booking: PlannerBooking): string[] {
  if (booking.booking_type !== 'flight') return [];
  const warnings: string[] = [];
  for (const endpoint of ['departure', 'arrival'] as const) {
    const stored = endpoint === 'departure' ? booking.start_at : booking.end_at;
    const airport = endpoint === 'departure' ? booking.departure_location : booking.arrival_location;
    if (!stored) continue;
    if (!flightDisplayParts(stored, airport)) { warnings.push(`${statusLabel(endpoint)} timezone is unknown. Its stored time is kept until you supply verified airport-local values.`); continue; }
    const original = booking.notes?.match(new RegExp(`${endpoint}\\s+(20\\d{2}-\\d{2}-\\d{2})[ T](\\d{2}:\\d{2})(Z|[+-]\\d{2}:\\d{2})?`, 'i'));
    if (original) {
      const expected = resolveFlightTime(`${original[1]}T${original[2]}${original[3] ?? ''}`, airport);
      if (!expected.utc || Date.parse(expected.utc) !== Date.parse(stored)) warnings.push(`${statusLabel(endpoint)} differs from the original local time, or the original timezone is uncertain. Check the confirmation.`);
    } else if (!/Airport-local time entered in Travel Hub/i.test(booking.notes ?? '')) warnings.push(`${statusLabel(endpoint)} is from an older record. Verify its airport-local time against the confirmation.`);
  }
  return warnings;
}
export function bookingFlightNumber(booking: PlannerBooking) { return persistedFlight(booking).flightNumber; }
export type ItineraryEntry = { key: string; recordId: string; kind: 'booking' | 'event'; date: string | null; time: string | null; title: string; location: string | null; sourceUrl: string | null; icon?: 'flight' | 'hotel' | 'ground' | 'activity' };
export function tripItinerary(bookings: PlannerBooking[], events: PlannerEvent[]): ItineraryEntry[] {
  const entries: ItineraryEntry[] = events.map(event => ({ key: `event:${event.id}`, recordId: event.id, kind: 'event', date: event.event_date, time: event.start_time?.slice(0, 5) ?? null, title: event.title, location: event.location, sourceUrl: event.url, icon: 'activity' }));
  for (const booking of bookings) {
    if (booking.status === 'cancelled') continue;
    const details = readItineraryBooking(booking.notes);
    const add = (suffix: string, date: string | null, time: string | null, title: string, location: string | null) => entries.push({ key: `${booking.id}:${suffix}`, recordId: booking.id, kind: 'booking', date, time, title, location, sourceUrl: booking.source_url, icon: booking.booking_type === 'flight' ? 'flight' : booking.booking_type === 'hotel' ? 'hotel' : booking.booking_type === 'other' && details?.kind !== 'ground' ? 'activity' : 'ground' });
    if (details) {
      add('start', details.date, details.startTime || null, booking.title, details.kind === 'activity' ? details.venue || details.address || null : details.departure);
      if (details.kind === 'ground' && details.arrivalDate) add('arrival', details.arrivalDate, details.endTime || null, `Arrival · ${details.arrival}`, details.arrival);
      continue;
    }
    if (booking.booking_type === 'flight') {
      const departure = flightLocalParts(booking, 'departure'), arrival = flightLocalParts(booking, 'arrival'), number = bookingFlightNumber(booking);
      add('departure', departure?.date ?? null, departure?.time ?? null, `Flight departure${number ? ` · ${number}` : ''}`, airportLabel(booking.departure_location));
      if (booking.end_at) add('arrival', arrival?.date ?? null, arrival?.time ?? null, `Flight arrival${number ? ` · ${number}` : ''}`, airportLabel(booking.arrival_location));
    } else if (booking.booking_type === 'hotel') {
      const stay = booking.accommodation_details;
      add('check-in', stay?.checkInDate ?? (legacyHotelDate(booking.start_at) || null), stay?.checkInTime || null, `Check-in · ${booking.title}`, stay?.address || booking.location);
      if (stay?.checkOutDate || booking.end_at) add('check-out', stay?.checkOutDate ?? (legacyHotelDate(booking.end_at) || null), stay?.checkOutTime || null, `Check-out · ${booking.title}`, stay?.address || booking.location);
    } else {
      const date = booking.start_at ? new Date(booking.start_at) : null;
      add('start', legacyHotelDate(booking.start_at) || null, date ? `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}` : null, booking.title, booking.location);
    }
  }
  return entries.sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || (a.time ?? '99:99').localeCompare(b.time ?? '99:99') || a.key.localeCompare(b.key));
}

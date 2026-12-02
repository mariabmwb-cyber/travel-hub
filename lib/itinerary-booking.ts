import { calendarDate } from './accommodation';
import { mergeBookingNotes } from './booking-notes';

export type ItineraryBookingKind = 'activity' | 'ground';
export type ItineraryBookingDraft = {
  kind: ItineraryBookingKind; name: string; date: string; startTime: string; endTime: string;
  venue: string; address: string; departure: string; arrival: string; arrivalDate: string;
  operator: string; serviceNumber: string; transportType: string; price: string; currency: string;
  reference: string; seat: string; notes: string;
};
export const emptyItineraryBooking = (kind: ItineraryBookingKind): ItineraryBookingDraft => ({ kind, name: '', date: '', startTime: '', endTime: '', venue: '', address: '', departure: '', arrival: '', arrivalDate: '', operator: '', serviceNumber: '', transportType: 'other', price: '', currency: '', reference: '', seat: '', notes: '' });
export function validateItineraryBooking(input: unknown, kind: ItineraryBookingKind) {
  const value = emptyItineraryBooking(kind), errors: string[] = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { value, errors: ['Enter booking details.'] };
  for (const key of Object.keys(value) as (keyof ItineraryBookingDraft)[]) {
    const raw = (input as Record<string, unknown>)[key];
    const limit = key === 'notes' ? 2000 : key === 'address' ? 500 : key === 'reference' || key === 'departure' || key === 'arrival' ? 80 : 150;
    if (typeof raw !== 'string' || raw.length > limit) errors.push(`Invalid ${key}.`);
    else if (key !== 'kind') value[key] = raw.trim();
  }
  if ((input as Record<string, unknown>).kind !== kind) errors.push('Choose the correct booking type.');
  if (kind === 'activity' && !value.name) errors.push('Event name is required.');
  if (kind === 'ground' && (!value.departure || !value.arrival)) errors.push('Departure and arrival locations are required.');
  if (!calendarDate(value.date)) errors.push(kind === 'activity' ? 'Enter a valid event date.' : 'Enter a valid departure date.');
  if (!['train', 'bus', 'transfer', 'ferry', 'car_rental', 'other'].includes(value.transportType)) errors.push('Choose a transport type.');
  for (const key of ['startTime', 'endTime'] as const) if (value[key] && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value[key])) errors.push('Enter valid times or leave them empty.');
  if (value.arrivalDate && !calendarDate(value.arrivalDate)) errors.push('Enter a valid arrival date.');
  if (value.arrivalDate && calendarDate(value.date) && value.arrivalDate < value.date) errors.push('Arrival date must not precede departure date.');
  if (value.price && (!/^\d+(?:\.\d{1,2})?$/.test(value.price) || !Number.isFinite(Number(value.price)) || Number(value.price) > 999999999)) errors.push('Enter a non-negative total price with at most two decimals.');
  value.currency = value.currency.toUpperCase();
  if (value.currency && !/^[A-Z]{3}$/.test(value.currency)) errors.push('Use a three-letter currency code.');
  if (value.price && !value.currency) errors.push('Add the currency for the total price.');
  return { value, errors };
}
const marker = 'BOOKING_DETAILS_V1 ';
export function readItineraryBooking(notes: string | null | undefined): ItineraryBookingDraft | null {
  const line = notes?.split('\n').find(value => value.startsWith(marker));
  if (!line || line.length > 12000) return null;
  try {
    const raw = JSON.parse(line.slice(marker.length));
    if (!['activity', 'ground'].includes(raw.kind)) return null;
    const result = validateItineraryBooking({ ...raw, notes: '' }, raw.kind);
    return result.errors.length ? null : result.value;
  } catch { return null; }
}
export function writeItineraryBooking(original: string | null | undefined, value: ItineraryBookingDraft): string {
  const retained = (original ?? '').split('\n').filter(line => !line.startsWith(marker)).join('\n');
  const { notes, ...details } = value;
  return [mergeBookingNotes(retained, notes), marker + JSON.stringify(details)].filter(Boolean).join('\n');
}
const normalized = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim().replace(/:/g, '%3A');
export function itineraryBookingIdentity(value: ItineraryBookingDraft): string {
  return value.kind === 'activity' ? `activity:${normalized(value.name)}:${value.date}:${normalized(value.venue)}:${normalized(value.reference)}` : `ground:${value.transportType}:${normalized(value.departure)}:${normalized(value.arrival)}:${value.date}:${normalized(value.reference)}:${value.reference ? '' : normalized(value.operator + ' ' + value.serviceNumber + ' ' + value.startTime)}`;
}
export function itineraryBookingFields(value: ItineraryBookingDraft) {
  return { booking_type: value.kind === 'activity' ? 'other' : value.transportType, title: value.kind === 'activity' ? value.name : `${value.departure} → ${value.arrival}`, provider: value.operator || null, confirmation_number: value.reference || null,
    start_at: null, end_at: null, departure_location: value.kind === 'ground' ? value.departure : null, arrival_location: value.kind === 'ground' ? value.arrival : null, location: value.address || value.venue || null,
    price: value.price ? Number(value.price) : null, currency: value.currency || null };
}

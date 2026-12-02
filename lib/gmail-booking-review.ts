import type { FlightBooking } from './flight-booking-parser';
import { isBookingEmail, type EmailClassification } from './gmail-classification';
import { canReviewSelectedEmail } from './gmail-search';
import { resolveFlightTime } from './flight-times';
import { bookingIdentity, legacyBookingIdentity } from './booking-identity';
import { isGmailSourceDuplicate } from './gmail-import-error';
import { bookingImportStatus, importManifest, recordsForMessage, segmentMatchesImport, isFlightImport, type PersistedGmailBooking } from './gmail-import-status';

export class BookingReviewError extends Error {}

export type SegmentDraft = {
  airline: string; flightNumber: string; departureAirport: string; arrivalAirport: string;
  departureDate: string; departureClock: string; departureOffset: string;
  arrivalDate: string; arrivalClock: string; arrivalOffset: string;
};
export const emptySegment = (): SegmentDraft => ({ airline: '', flightNumber: '', departureAirport: '', arrivalAirport: '', departureDate: '', departureClock: '', departureOffset: '', arrivalDate: '', arrivalClock: '', arrivalOffset: '' });

export type ParsingAssessment = { classification: EmailClassification; blocked: boolean; segments: { values: SegmentDraft; missing: string[] }[] };
const required = { flightNumber: 'Flight number', departureAirport: 'Departure airport', arrivalAirport: 'Arrival airport', departureDate: 'Departure date', departureClock: 'Departure time', arrivalDate: 'Arrival date', arrivalClock: 'Arrival time' } as const;

function splitTime(timestamp: string | null, clock?: string | null) {
  const match = timestamp?.match(/^(20\d{2}-\d{2}-\d{2})T((?:[01]\d|2[0-3]):[0-5]\d)(?::[0-5]\d(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/);
  return { date: match?.[1] ?? '', clock: match?.[2] ?? (/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(clock ?? '') ? clock! : ''), offset: match?.[3] === 'Z' ? '+00:00' : match?.[3] ?? '' };
}

export function canReviewBooking(classification: EmailClassification, flights: FlightBooking[], cancelled = false, selectedEmail = false): boolean {
  return (selectedEmail ? canReviewSelectedEmail(classification, cancelled) : isBookingEmail(classification)) && !cancelled && !flights.some(flight => flight.cancelled);
}

export function buildParsingAssessment(flights: FlightBooking[], classification: EmailClassification, cancelled = false): ParsingAssessment {
  const segments = flights.map(flight => {
    const departure = splitTime(flight.departureTime, flight.departureLocalTime);
    const arrival = splitTime(flight.arrivalTime, flight.arrivalLocalTime);
    const values: SegmentDraft = {
      // Fixed provider labels only; never pass arbitrary email prose or reference fields.
      airline: /^(Ryanair|Wizz Air|Aegean Airlines)$/i.test(flight.airline ?? '') ? flight.airline! : '',
      flightNumber: /^(?=[A-Z0-9\s]*[A-Z])[A-Z0-9]{2,3}\s*\d{1,4}[A-Z]?$/i.test(flight.flightNumber ?? '') ? flight.flightNumber!.replace(/\s/g, '').toUpperCase() : '',
      departureAirport: /^[A-Z]{3}$/.test(flight.departureAirport ?? '') ? flight.departureAirport! : '',
      arrivalAirport: /^[A-Z]{3}$/.test(flight.arrivalAirport ?? '') ? flight.arrivalAirport! : '',
      departureDate: departure.date, departureClock: departure.clock, departureOffset: departure.offset,
      arrivalDate: arrival.date, arrivalClock: arrival.clock, arrivalOffset: arrival.offset,
    };
    return { values, missing: Object.entries(required).filter(([key]) => !values[key as keyof SegmentDraft]).map(([, label]) => label) };
  });
  return { classification, blocked: !canReviewBooking(classification, flights, cancelled), segments };
}

export function validateReviewSegments(input: unknown): { flights: FlightBooking[]; errors: string[] } {
  const errors: string[] = [];
  if (!Array.isArray(input) || input.length < 1 || input.length > 20) return { flights: [], errors: ['Add between 1 and 20 flight segments.'] };
  const flights: FlightBooking[] = [];
  input.forEach((raw, index) => {
    if (!raw || typeof raw !== 'object') { errors.push(`Segment ${index + 1}: invalid fields.`); return; }
    const row = raw as Record<string, unknown>;
    if (Object.keys(emptySegment()).some(key => typeof row[key] !== 'string' || (row[key] as string).length > 100)) { errors.push(`Segment ${index + 1}: invalid fields.`); return; }
    const value = Object.fromEntries(Object.keys(emptySegment()).map(key => [key, (row[key] as string).trim()])) as SegmentDraft;
    value.flightNumber = value.flightNumber.replace(/\s/g, '').toUpperCase();
    value.departureAirport = value.departureAirport.toUpperCase(); value.arrivalAirport = value.arrivalAirport.toUpperCase();
    const issue = (message: string) => errors.push(`Segment ${index + 1}: ${message}`);
    for (const [key, label] of Object.entries(required)) if (!value[key as keyof SegmentDraft]) issue(`${label} is required.`);
    if (!/^(?=[A-Z0-9]*[A-Z])[A-Z0-9]{2,3}\d{1,4}[A-Z]?$/.test(value.flightNumber)) issue('Enter a flight number including the airline code (for example A3601).');
    if (![value.departureAirport, value.arrivalAirport].every(code => /^[A-Z]{3}$/.test(code))) issue('Airports must be three-letter IATA codes.');
    if (value.departureAirport === value.arrivalAirport) issue('Departure and arrival airports must differ.');
    const timestamp = (date: string, clock: string, offset: string) => {
      if (!/^20\d{2}-\d{2}-\d{2}$/.test(date) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(clock) || (offset && !/^[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00)$/.test(offset))) return null;
      return `${date}T${clock}${offset}`;
    };
    const departureTime = timestamp(value.departureDate, value.departureClock, value.departureOffset);
    const arrivalTime = timestamp(value.arrivalDate, value.arrivalClock, value.arrivalOffset);
    const departure = resolveFlightTime(departureTime, value.departureAirport);
    const arrival = resolveFlightTime(arrivalTime, value.arrivalAirport);
    if (!departure.utc) issue(`Departure: ${departure.reason}. Supply the UTC offset shown by the airline if needed.`);
    if (!arrival.utc) issue(`Arrival: ${arrival.reason}. Supply the UTC offset shown by the airline if needed.`);
    if (departure.utc && arrival.utc && arrival.utc <= departure.utc) issue('Arrival must be after departure in actual airport time.');
    flights.push({ airline: value.airline || null, flightNumber: value.flightNumber, departureAirport: value.departureAirport, arrivalAirport: value.arrivalAirport, departureTime, arrivalTime, reservationNumber: null });
  });
  const keys = flights.map(flight => bookingIdentity('review', flight));
  if (new Set(keys).size !== keys.length) errors.push('The same flight segment is listed more than once.');
  return { flights, errors };
}

export type ReviewedBookingRow = { user_id: string; trip_id: string; booking_type: 'flight' | 'hotel' | 'other' | 'train' | 'bus' | 'transfer' | 'ferry' | 'car_rental'; title: string; provider: string | null; confirmation_number: string | null; status: 'confirmed'; start_at: string | null; end_at: string | null; departure_location: string | null; arrival_location: string | null; location: string | null; price?: number | null; currency?: string | null; accommodation_details?: import('./accommodation').AccommodationDetails; notes: string; source_type: 'gmail'; source_item_id: string; source_url: string };
export type ReviewRepository = { ownsTrip: (tripId: string) => Promise<boolean>; existing: (keys: string[]) => Promise<string[]>; insert: (rows: ReviewedBookingRow[]) => Promise<{ code: string; message: string } | null>; forMessage?: () => Promise<PersistedGmailBooking[]> };

// All rows are validated before one atomic INSERT. Known races re-read existing IDs
// and retry only unsaved rows; arbitrary database errors are never called duplicates.
export async function importReviewedBooking(repo: ReviewRepository, input: { userId: string; messageId: string; threadId?: string | null; tripId: string; segments: unknown; confirmed: boolean }, source: { classification: EmailClassification; flights: FlightBooking[]; cancelled: boolean; selectedEmail?: boolean }) {
  if (!input.confirmed) throw new BookingReviewError('Confirm that you reviewed the booking before importing.');
  if (!canReviewBooking(source.classification, source.flights, source.cancelled, source.selectedEmail)) throw new BookingReviewError('This message cannot create bookings (cancellation, schedule change or non-booking message).');
  const validated = validateReviewSegments(input.segments);
  if (validated.errors.length) throw new BookingReviewError(validated.errors.join(' '));
  if (!await repo.ownsTrip(input.tripId)) throw new BookingReviewError('Choose an existing trip belonging to your account.');
  const message = { id: input.messageId, threadId: input.threadId };
  const persisted = recordsForMessage(message, (await repo.forMessage?.() ?? []).filter(isFlightImport));
  const status = bookingImportStatus(message, persisted, buildParsingAssessment(source.flights, source.classification));
  if (status.state === 'complete') return { imported: 0, existing: persisted.length, sourceIds: persisted.map(record => record.source_item_id!).filter(Boolean) };
  const rows = validated.flights.map(flight => {
    // Keep a known original reference only for an unambiguously matching segment.
    const matches = source.flights.filter(original => original.flightNumber?.replace(/\s/g, '').toUpperCase() === flight.flightNumber);
    const reservationNumber = matches.length === 1 ? matches[0].reservationNumber : null;
    const resolved = { ...flight, reservationNumber };
    const start = resolveFlightTime(flight.departureTime, flight.departureAirport);
    const end = resolveFlightTime(flight.arrivalTime, flight.arrivalAirport);
    return { user_id: input.userId, trip_id: input.tripId, booking_type: 'flight' as const, title: `${flight.departureAirport} → ${flight.arrivalAirport}`, provider: flight.airline, confirmation_number: reservationNumber, status: 'confirmed' as const,
      start_at: start.utc!, end_at: end.utc!, departure_location: flight.departureAirport!, arrival_location: flight.arrivalAirport!, location: flight.arrivalAirport!,
      notes: `Flight ${flight.flightNumber}. Manually reviewed from Gmail. Airport local times: departure ${flight.departureTime} (${start.timeZone ?? 'explicit offset'}), arrival ${flight.arrivalTime} (${end.timeZone ?? 'explicit offset'}).`,
      source_type: 'gmail' as const, source_item_id: bookingIdentity(input.messageId, resolved), source_url: `https://mail.google.com/mail/u/0/#all/${input.threadId || input.messageId}`,
      legacyId: legacyBookingIdentity(input.messageId, resolved) };
  });
  const allKeys = rows.map(row => row.source_item_id);
  const normalizedDrafts = buildParsingAssessment(validated.flights, source.classification).segments.map(segment => segment.values);
  const persistedMatches = new Set(rows.filter((_, index) => persisted.some(record => segmentMatchesImport(normalizedDrafts[index], record))).map(row => row.source_item_id));
  const expectedIds = [...new Set([...status.expectedIds, ...persisted.map(record => record.source_item_id).filter((id): id is string => !!id), ...rows.filter(row => !persistedMatches.has(row.source_item_id)).map(row => row.source_item_id)])];
  for (const row of rows) row.notes += importManifest(input.messageId, expectedIds, Math.max(source.flights.length, expectedIds.length));
  let imported = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    const existing = new Set(await repo.existing(rows.flatMap(row => [row.source_item_id, row.legacyId])));
    const pending = rows.filter(row => !persistedMatches.has(row.source_item_id) && !existing.has(row.source_item_id) && !existing.has(row.legacyId));
    if (!pending.length) return { imported, existing: rows.length - imported, sourceIds: allKeys };
    const error = await repo.insert(pending.map(row => Object.fromEntries(Object.entries(row).filter(([key]) => key !== "legacyId")) as unknown as ReviewedBookingRow));
    if (!error) { imported = pending.length; return { imported, existing: rows.length - imported, sourceIds: allKeys }; }
    if (!isGmailSourceDuplicate(error)) throw new BookingReviewError('The database rejected the import. No flight segments from this confirmation were saved.');
  }
  throw new BookingReviewError('A simultaneous import could not be reconciled. Search again before retrying.');
}

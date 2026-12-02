import { flightDisplayParts } from './flight-times';
import type { SegmentDraft, ParsingAssessment } from './gmail-booking-review';

export type PersistedGmailBooking = {
  booking_type?: string;
  source_item_id: string | null; source_url: string | null; notes?: string | null;
  start_at?: string | null; end_at?: string | null; departure_location?: string | null; arrival_location?: string | null;
  provider?: string | null; trip_id?: string | null;
};
type MessageSource = { id: string; threadId?: string | null };
const marker = 'GMAIL_IMPORT_V1 ';

function manifest(record: PersistedGmailBooking): { messageId: string; sourceIds: string[]; segmentCount?: number } | null {
  const line = record.notes?.split('\n').find(value => value.startsWith(marker));
  if (!line) return null;
  try {
    const value = JSON.parse(line.slice(marker.length));
    return typeof value.messageId === 'string' && Array.isArray(value.sourceIds) && value.sourceIds.length <= 100 && value.sourceIds.every((id: unknown) => typeof id === 'string' && id.length <= 1000) ? value : null;
  } catch { return null; }
}

export function importManifest(messageId: string, sourceIds: string[], segmentCount = sourceIds.length): string {
  return `\n${marker}${JSON.stringify({ messageId, sourceIds: [...new Set(sourceIds)], segmentCount })}`;
}

export function recordsForMessage(message: MessageSource, records: PersistedGmailBooking[]): PersistedGmailBooking[] {
  return records.filter(record => {
    const metadata = manifest(record);
    if (metadata) return metadata.messageId === message.id;
    if (record.source_item_id?.startsWith(`${message.id}:`)) return true;
    try {
      const url = new URL(record.source_url ?? '');
      const token = url.hash.match(/^#(?:all|inbox)\/([^/?]+)/)?.[1];
      return url.hostname === 'mail.google.com' && !!token && (token === message.id || token === message.threadId);
    } catch { return false; }
  });
}

export function persistedFlight(record: PersistedGmailBooking) {
  const canonical = record.source_item_id?.match(/^flight:([^:]+):(20\d{2}-\d{2}-\d{2}):([A-Z]{3}):([A-Z]{3}):/);
  const legacy = record.source_item_id?.match(/^[a-f0-9]+:([^:]+):/i);
  const noteNumber = record.notes?.match(/^Flight ([A-Z0-9]{2,3}\d{1,4}[A-Z]?)\./)?.[1];
  return { flightNumber: canonical?.[1] ?? legacy?.[1]?.replace(/\s/g, '').toUpperCase() ?? noteNumber ?? '',
    departureAirport: canonical?.[3] ?? record.departure_location ?? '', arrivalAirport: canonical?.[4] ?? record.arrival_location ?? '',
    departureDate: canonical?.[2] ?? flightDisplayParts(record.start_at ?? null, record.departure_location ?? null)?.date ?? '' };
}

export function segmentMatchesImport(segment: SegmentDraft, record: PersistedGmailBooking): boolean {
  const saved = persistedFlight(record);
  if (!segment.flightNumber || !saved.flightNumber || segment.flightNumber.replace(/\s/g, '').toUpperCase() !== saved.flightNumber) return false;
  return (['departureAirport', 'arrivalAirport', 'departureDate'] as const).every(key => !segment[key] || !saved[key] || segment[key].toUpperCase() === saved[key].toUpperCase());
}

export type ImportStatus = { state: 'none' | 'partial' | 'complete' | 'unknown'; bookings: PersistedGmailBooking[]; remaining: ParsingAssessment['segments']; expectedIds: string[] };

export function isFlightImport(row: PersistedGmailBooking): boolean { return row.booking_type ? row.booking_type === 'flight' : !/^(?:accommodation|activity|ground):/.test(row.source_item_id ?? ''); }

export function bookingImportStatus(message: MessageSource, records: PersistedGmailBooking[], assessment?: ParsingAssessment): ImportStatus {
  const bookings = recordsForMessage(message, records.filter(isFlightImport));
  const savedIds = new Set(bookings.map(record => record.source_item_id).filter((id): id is string => !!id));
  const expectedIds = [...new Set(bookings.flatMap(record => manifest(record)?.sourceIds ?? []))];
  // Match each record at most once, so repeated flight numbers on different dates
  // do not make an incomplete return itinerary look fully imported.
  const unused = new Set(bookings);
  const remaining = (assessment?.segments ?? []).filter(segment => {
    const matches = [...unused].filter(record => segmentMatchesImport(segment.values, record));
    if (matches.length !== 1) return true;
    unused.delete(matches[0]); return false;
  });
  const expectedCount = Math.max(expectedIds.length, ...bookings.map(record => {
    const count = manifest(record)?.segmentCount;
    return Number.isInteger(count) && count! > 0 && count! <= 100 ? count! : 0;
  }));
  const manifestComplete = expectedIds.length > 0 && expectedIds.every(id => savedIds.has(id)) && bookings.length >= expectedCount;
  const assessedCount = assessment?.segments.length ?? 0;
  const legacyUncertain = remaining.length > 0 && (remaining.length === assessedCount || bookings.length >= assessedCount);
  const state = !bookings.length ? 'none' : manifestComplete ? 'complete'
    : expectedIds.length ? 'partial' : assessedCount ? remaining.length ? legacyUncertain ? 'unknown' : 'partial' : 'complete' : 'unknown';
  // If old persisted records cannot be assigned safely to parsed segments, show
  // those records and ask only for genuinely remaining flights; do not reoffer all.
  return { state, bookings, remaining: manifestComplete || state === 'unknown' ? [] : remaining, expectedIds };
}

import { BookingReviewError, type ReviewRepository, type ReviewedBookingRow } from './gmail-booking-review';
import { canReviewSelectedEmail } from './gmail-search';
import type { EmailClassification } from './gmail-classification';
import { recordsForMessage, importManifest, type PersistedGmailBooking } from './gmail-import-status';
import { isGmailSourceDuplicate } from './gmail-import-error';
import { readItineraryBooking, validateItineraryBooking, writeItineraryBooking, itineraryBookingFields, itineraryBookingIdentity, type ItineraryBookingDraft, type ItineraryBookingKind } from './itinerary-booking';

export function itineraryImportStatus(message: { id: string; threadId?: string | null }, records: PersistedGmailBooking[], kind: ItineraryBookingKind, draft?: ItineraryBookingDraft) {
  return records.filter(row => (row.source_item_id?.startsWith(`${kind}:`) || readItineraryBooking(row.notes)?.kind === kind) && (recordsForMessage(message, [row]).length > 0 || (draft && !validateItineraryBooking(draft, kind).errors.length && row.source_item_id === itineraryBookingIdentity(draft))));
}
export async function importReviewedItinerary(repo: ReviewRepository, input: { userId: string; messageId: string; threadId?: string | null; tripId: string; confirmed: boolean; kind: ItineraryBookingKind; details: unknown }, source: { classification: EmailClassification; cancelled: boolean }) {
  if (!input.confirmed || !canReviewSelectedEmail(source.classification, source.cancelled)) throw new BookingReviewError('This message cannot create a new booking.');
  const { value, errors } = validateItineraryBooking(input.details, input.kind);
  if (errors.length) throw new BookingReviewError(errors.join(' '));
  if (!await repo.ownsTrip(input.tripId)) throw new BookingReviewError('Choose an existing trip belonging to your account.');
  const saved = itineraryImportStatus({ id: input.messageId, threadId: input.threadId }, await repo.forMessage?.() ?? [], input.kind);
  if (saved.length) return { imported: 0, existing: saved.length, sourceIds: saved.map(row => row.source_item_id).filter(Boolean) };
  const key = itineraryBookingIdentity(value);
  const row: ReviewedBookingRow = { ...itineraryBookingFields(value), booking_type: value.kind === 'activity' ? 'other' : value.transportType as ReviewedBookingRow['booking_type'], user_id: input.userId, trip_id: input.tripId, status: 'confirmed',
    notes: writeItineraryBooking(importManifest(input.messageId, [key]), value), source_type: 'gmail', source_item_id: key, source_url: `https://mail.google.com/mail/u/0/#all/${input.threadId || input.messageId}` };
  for (let attempt = 0; attempt < 3; attempt++) {
    if ((await repo.existing([key])).length) return { imported: 0, existing: 1, sourceIds: [key] };
    const error = await repo.insert([row]);
    if (!error) return { imported: 1, existing: 0, sourceIds: [key] };
    if (!isGmailSourceDuplicate(error)) throw new BookingReviewError('The database rejected the import. No booking was saved.');
  }
  throw new BookingReviewError('A simultaneous import could not be reconciled. Search again before retrying.');
}

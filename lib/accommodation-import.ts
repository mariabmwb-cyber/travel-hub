import { accommodationDetails, accommodationIdentity, validateAccommodation, type AccommodationDraft } from './accommodation';
import { BookingReviewError, type ReviewedBookingRow, type ReviewRepository } from './gmail-booking-review';
import { isBookingEmail, type EmailClassification } from './gmail-classification';
import { importManifest, recordsForMessage, type PersistedGmailBooking } from './gmail-import-status';
import { isGmailSourceDuplicate } from './gmail-import-error';
import { canReviewSelectedEmail } from './gmail-search';

export function accommodationImportStatus(message: { id: string; threadId?: string | null }, records: PersistedGmailBooking[], draft?: AccommodationDraft) {
  const hotels = records.filter(row => row.booking_type === 'hotel' || row.source_item_id?.startsWith('accommodation:'));
  return hotels.filter(row => recordsForMessage(message, [row]).length || (draft && row.source_item_id === accommodationIdentity(draft)));
}
export async function importReviewedAccommodation(repo: ReviewRepository, input: { userId: string; messageId: string; threadId?: string | null; tripId: string; accommodation: unknown; confirmed: boolean }, source: { classification: EmailClassification; cancelled: boolean; selectedEmail?: boolean }) {
  if (!input.confirmed || source.cancelled || !(source.selectedEmail ? canReviewSelectedEmail(source.classification, source.cancelled) : isBookingEmail(source.classification))) throw new BookingReviewError('Only reviewed, non-cancelled booking confirmations can be imported.');
  const { value, errors } = validateAccommodation(input.accommodation);
  if (errors.length) throw new BookingReviewError(errors.join(' '));
  if (!await repo.ownsTrip(input.tripId)) throw new BookingReviewError('Choose an existing trip belonging to your account.');
  const saved = accommodationImportStatus({ id: input.messageId, threadId: input.threadId }, await repo.forMessage?.() ?? []);
  if (saved.length) return { imported: 0, existing: saved.length, sourceIds: saved.map(row => row.source_item_id).filter(Boolean) };
  const key = accommodationIdentity(value);
  const row: ReviewedBookingRow = { user_id: input.userId, trip_id: input.tripId, booking_type: 'hotel', title: value.propertyName, provider: value.provider || null, confirmation_number: value.confirmationNumber || null, status: 'confirmed',
    start_at: null, end_at: null, departure_location: null, arrival_location: null, location: value.address || value.city || null,
    price: value.totalPrice ? Number(value.totalPrice) : null, currency: value.currency || null, accommodation_details: accommodationDetails(value),
    notes: value.notes + importManifest(input.messageId, [key]), source_type: 'gmail', source_item_id: key, source_url: `https://mail.google.com/mail/u/0/#all/${input.threadId || input.messageId}` };
  for (let attempt = 0; attempt < 3; attempt++) {
    if ((await repo.existing([key])).length) return { imported: 0, existing: 1, sourceIds: [key] };
    const error = await repo.insert([row]);
    if (!error) return { imported: 1, existing: 0, sourceIds: [key] };
    if (!isGmailSourceDuplicate(error)) throw new BookingReviewError(error.code === 'PGRST204' || error.code === '42703' ? 'Accommodation storage is not available. Ask the project owner to review and apply migration 202611260001_accommodation_details.sql.' : 'The database rejected the accommodation import. No booking was saved.');
  }
  throw new BookingReviewError('A simultaneous import could not be reconciled. Search again before retrying.');
}

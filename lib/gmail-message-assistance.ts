import type { gmail_v1 } from 'googleapis';
import { extractItineraryBooking } from './itinerary-booking-assistance';
import { validateItineraryBooking } from './itinerary-booking';
import { extractGmailText } from './gmail-message-parser';
import { extractFlightBookings, isCancellation, type FlightBooking } from './flight-booking-parser';
import { extractAccommodationBookings } from './accommodation-parser';
import type { AccommodationDraft } from './accommodation';
import { classifyEmail, emailMetadataTypes } from './gmail-classification';
import { buildParsingAssessment } from './gmail-booking-review';
import { canReviewSelectedEmail, detectedBookingKind } from './gmail-search';

/** Parser failures must not make matching messages disappear. The source is still
 * read and classified server-side for cancellation / operational safeguards. */
export function gmailMessageAssistance(payload: gmail_v1.Schema$MessagePart | undefined, context: { from: string; subject: string }) {
  const text = extractGmailText(payload);
  let flights: FlightBooking[] = [], stays: AccommodationDraft[] = [];
  try { flights = extractFlightBookings(payload, context); } catch { /* Manual completion remains available. Never log the source. */ }
  try { stays = extractAccommodationBookings(payload, context); } catch { /* Independent parser assistance. */ }
  const cancelled = isCancellation(`${context.subject}\n${text}`) || flights.some(flight => flight.cancelled === true);
  const classification = classifyEmail({ ...context, body: text, flightCount: flights.length, accommodationCount: stays.length, cancelled, metadataTypes: emailMetadataTypes(payload) });
  const itineraryDrafts = { activity: extractItineraryBooking(text, 'activity'), ground: extractItineraryBooking(text, 'ground') };
  const activityComplete = !validateItineraryBooking(itineraryDrafts.activity, 'activity').errors.length;
  const groundComplete = !validateItineraryBooking(itineraryDrafts.ground, 'ground').errors.length;
  const genericKind = activityComplete === groundComplete ? null : activityComplete ? 'activity' as const : 'ground' as const;
  const blocked = cancelled || classification.kind === 'cancellation';
  return { text, flights, stays, itineraryDrafts, cancelled: blocked, classification, parsingAssessment: buildParsingAssessment(flights, classification, blocked), detectedKind: detectedBookingKind(flights, stays) ?? genericKind, reviewAllowed: canReviewSelectedEmail(classification, blocked) };
}

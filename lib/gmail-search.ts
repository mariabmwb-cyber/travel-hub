import { isBookingEmail, type EmailClassification } from './gmail-classification';
import type { FlightBooking } from './flight-booking-parser';
import type { AccommodationDraft } from './accommodation';
import type { ItineraryBookingDraft } from './itinerary-booking';

export function gmailKeywordQuery(parameters: URLSearchParams): string | null {
  if (!parameters.has('q')) return null;
  const query = parameters.get('q')!.trim();
  if (!query || query.length > 1000 || /[\u0000-\u001f]/.test(query)) throw new Error('Enter a Gmail search query of up to 1,000 characters.');
  return query;
}

/** Manual selection can recover unknown confirmations, never known operational notices. */
export function canReviewSelectedEmail(classification: EmailClassification, cancelled = false): boolean {
  return !cancelled && (isBookingEmail(classification) || classification.kind === 'other');
}

export function detectedBookingKind(flights: FlightBooking[], stays: AccommodationDraft[]): 'flight' | 'accommodation' | null {
  const flightEvidence = flights.some(value => !!(value.flightNumber || value.departureAirport || value.arrivalAirport));
  const stayEvidence = stays.some(value => !!(value.checkInDate || value.checkOutDate));
  return flightEvidence === stayEvidence ? null : flightEvidence ? 'flight' : 'accommodation';
}
export type NoticeMessage = { id: string; threadId?: string | null; classification: EmailClassification; flightBookings?: FlightBooking[]; accommodationBookings?: AccommodationDraft[]; itineraryDrafts?: { activity: ItineraryBookingDraft; ground: ItineraryBookingDraft } };
export function relatedBookingNotices(message: NoticeMessage, loaded: NoticeMessage[]): NoticeMessage[] {
  return loaded.filter(other => {
    if (other.id === message.id || !['cancellation', 'schedule_change', 'modification'].includes(other.classification.kind)) return false;
    if (message.threadId && message.threadId === other.threadId) return true;
    const flights = message.flightBookings?.some(flight => other.flightBookings?.some(notice =>
      flight.reservationNumber && flight.reservationNumber === notice.reservationNumber && flight.airline === notice.airline ||
      flight.flightNumber && flight.flightNumber === notice.flightNumber && flight.departureAirport && flight.departureAirport === notice.departureAirport && flight.departureTime?.slice(0, 10) === notice.departureTime?.slice(0, 10) && !!flight.departureTime));
    const stays = message.accommodationBookings?.some(stay => other.accommodationBookings?.some(notice =>
      stay.confirmationNumber && stay.confirmationNumber === notice.confirmationNumber && stay.propertyName && stay.propertyName === notice.propertyName ||
      stay.propertyName && stay.propertyName === notice.propertyName && stay.checkInDate && stay.checkInDate === notice.checkInDate && stay.checkOutDate && stay.checkOutDate === notice.checkOutDate));
    const generic = (['activity', 'ground'] as const).some(kind => {
      const booking = message.itineraryDrafts?.[kind], notice = other.itineraryDrafts?.[kind];
      if (!booking || !notice || !booking.reference || booking.reference !== notice.reference) return false;
      return kind === 'activity' ? !!booking.name && booking.name === notice.name : !!booking.departure && !!booking.arrival && booking.departure === notice.departure && booking.arrival === notice.arrival;
    });
    return !!(flights || stays || generic);
  });
}

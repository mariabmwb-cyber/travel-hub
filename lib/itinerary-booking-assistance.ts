import { parseHotelDate, parseTotalPrice } from './accommodation-parser';
import { emptyItineraryBooking, type ItineraryBookingKind, type ItineraryBookingDraft } from './itinerary-booking';
/** Small provider-independent assistance. Only explicit labels and full calendar
 * dates are used; no subject/sender guesses, timezone inference or nightly prices. */
export function extractItineraryBooking(text: string, kind: ItineraryBookingKind): ItineraryBookingDraft {
  const value = emptyItineraryBooking(kind);
  const lines = text.split('\n').map(line => line.trim());
  const field = (labels: string) => {
    const expression = new RegExp(`^(?:${labels})\\s*:\\s*(.+)$`, 'i');
    const found = lines.map(line => line.match(expression)?.[1]).find(Boolean);
    return found && found.length <= 150 ? found : '';
  };
  const clock = (raw: string) => raw.match(/\b((?:[01]\d|2[0-3]):[0-5]\d)\b/)?.[1] ?? '';
  value.name = kind === 'activity' ? field('event name|event|activity name|concert|exhibition') : '';
  value.date = parseHotelDate(field(kind === 'activity' ? 'event date|activity date' : 'departure date'));
  value.startTime = clock(field(kind === 'activity' ? 'start time|event time' : 'departure time'));
  value.endTime = clock(field(kind === 'activity' ? 'end time' : 'arrival time'));
  value.arrivalDate = kind === 'ground' ? parseHotelDate(field('arrival date')) : '';
  value.venue = field('venue'); value.address = field('address'); value.seat = field('seat(?:/sector)?|sector');
  value.departure = kind === 'ground' ? field('departure location|departure station|pickup location') : ''; value.arrival = kind === 'ground' ? field('arrival location|arrival station|dropoff location') : '';
  value.operator = field('operator'); value.serviceNumber = field('service number|train number|bus number'); value.reference = field('confirmation reference|booking reference|confirmation number');
  if (value.departure.length > 80) value.departure = ''; if (value.arrival.length > 80) value.arrival = ''; if (value.reference.length > 80) value.reference = '';
  const type = field('transport type').toLowerCase(); if (['train', 'bus', 'transfer', 'ferry', 'car_rental', 'other'].includes(type)) value.transportType = type;
  const total = field('total price|total booking price'); if (!/deposit|per night|per person|tax only/i.test(total)) { const price = parseTotalPrice(total); value.price = price.totalPrice; value.currency = price.currency; }
  return value;
}

import { canImportEmail, type EmailClassification } from './gmail-classification';

type Itinerary = { flightNumber: string | null; departureAirport: string | null; arrivalAirport: string | null; departureTime: string | null; arrivalTime: string | null; cancelled?: boolean };

export function isCompleteFlight(flight: Itinerary): boolean {
  return !!(flight.flightNumber && flight.departureAirport && flight.arrivalAirport && flight.departureTime && flight.arrivalTime);
}

export function isUpcomingImportableFlight(flight: Itinerary, classification: EmailClassification, today: string): boolean {
  return canImportEmail(classification) && !flight.cancelled && isCompleteFlight(flight) && flight.departureTime!.slice(0, 10) >= today;
}

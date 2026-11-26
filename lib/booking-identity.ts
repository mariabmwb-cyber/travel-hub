type FlightIdentity = {
  airline: string | null; flightNumber: string | null; departureTime: string | null;
  departureAirport: string | null; arrivalAirport: string | null; reservationNumber: string | null;
};

export function bookingIdentity(messageId: string, flight: FlightIdentity): string {
  const clean = (value: string | null) => (value ?? "").replace(/\s+/g, "").toUpperCase();
  if (flight.flightNumber && flight.departureTime && flight.departureAirport && flight.arrivalAirport) {
    return ["flight", clean(flight.flightNumber), flight.departureTime.slice(0, 10), clean(flight.departureAirport), clean(flight.arrivalAirport), clean(flight.reservationNumber)].join(":");
  }
  return `${messageId}:${flight.flightNumber ?? ""}:${flight.departureTime ?? ""}:${flight.departureAirport ?? ""}`;
}

export function legacyBookingIdentity(messageId: string, flight: FlightIdentity): string {
  return `${messageId}:${flight.flightNumber ?? ""}:${flight.departureTime ?? ""}:${flight.departureAirport ?? ""}`;
}

import type { gmail_v1 } from 'googleapis';

export type EmailKind = 'booking_confirmation' | 'potential_booking' | 'promotion' | 'boarding_pass' | 'check_in' | 'ancillary' | 'cancellation' | 'schedule_change' | 'financial' | 'booking_reminder' | 'modification' | 'review_request' | 'other';
export type EmailClassification = { kind: EmailKind; reason: string };
export type ClassificationInput = { from: string; subject: string; body: string; flightCount: number; accommodationCount?: number; cancelled?: boolean; metadataTypes?: string[] };

export function emailMetadataTypes(payload: gmail_v1.Schema$MessagePart | undefined): string[] {
  const types = new Set<string>();
  const visit = (part: gmail_v1.Schema$MessagePart | undefined) => {
    if (!part) return;
    if (part.body?.data && /^text\/(html|plain)$/.test(part.mimeType ?? '')) {
      const text = Buffer.from(part.body.data, 'base64url').toString('utf8');
      for (const match of text.matchAll(/(?:schema\.org\/|"@type"\s*:\s*")(FlightReservation|LodgingReservation|BoardingPass|ReservationCancelled|FlightCancelled)\b/g)) types.add(match[1]);
      for (const match of text.matchAll(/"@type"\s*:\s*\[([^\]]{1,500})\]/g)) {
        for (const type of match[1].matchAll(/"(?:https?:\/\/schema\.org\/)?(FlightReservation|LodgingReservation|BoardingPass|ReservationCancelled|FlightCancelled)"/g)) types.add(type[1]);
      }
    }
    part.parts?.forEach(visit);
  };
  visit(payload);
  return [...types];
}

export function classifyEmail(input: ClassificationInput): EmailClassification {
  const subject = input.subject.replace(/\s+/g, ' ').trim();
  const body = input.body.replace(/\s+/g, ' ');
  const opening = body.slice(0, 1600);
  const types = input.metadataTypes ?? [];
  const result = (kind: EmailKind, reason: string): EmailClassification => ({ kind, reason });
  if (/\b(?:event|concert|ticket|train|bus|transfer|excursion|activity|service)\b.{0,35}\bcancell?ed\b|\b(?:event|ticket|train|bus|transfer) cancellation\b/i.test(subject) || /\byour (?:event|concert|ticket|train|bus|transfer|excursion|activity|service).{0,35}(?:has been|is|was) cancell?ed\b/i.test(opening)) return result('cancellation', 'Cancellation notice; no new booking.');
  if (/\b(?:event|concert|ticket|train|bus|transfer|excursion|activity|service)\b.{0,35}\b(?:rescheduled|postponed|changed)\b/i.test(subject)) return result('schedule_change', 'Booking update; review before adding or editing a booking.');

  if (/car rentals?|car hire|rent a car|alquiler de coches|mietwagen/i.test(subject) && /offer|deal|save|discount|book now|oferta|rabatt|angebote/i.test(subject) && !/confirm(?:ation|ed)|best[aä]tigung|confirmaci[oó]n/i.test(subject)) return result('promotion', 'Car rental advertisement, not a new accommodation reservation.');
  const lodging = (input.accommodationCount ?? 0) > 0 || types.includes('LodgingReservation') || /hotel|accommodation|lodging|alojamiento|unterkunft|booking\.com|\bhrs\b/i.test(input.from + ' ' + subject + ' ' + opening);
  if (lodging) {
    if (/your (?:booking|reservation) has been (?:modified|updated|changed)|su reserva (?:se ha|ha sido) modificad[ao]|ihre buchung wurde ge[aä]ndert/i.test(opening)) return result('modification', 'Explicit booking modification; review original email.');
    if (/we have cancell?ed your (?:booking|reservation)|hemos cancelado su reserva/i.test(opening)) return result('cancellation', 'Explicit accommodation cancellation; review original email.');
    if (/cancellation confirmation|booking cancelled|reservation cancelled|cancelaci[oó]n confirmada|reserva cancelada|stornierungsbest[aä]tigung|buchung storniert/i.test(subject) || /your (?:booking|reservation) (?:has been |is )cancelled|su reserva (?:ha sido |est[aá] )cancelada|ihre buchung wurde storniert/i.test(opening)) return result('cancellation', 'Accommodation cancellation; review the original email.');
    if (/booking (?:modified|updated|changed)|reservation (?:modification|updated|changed)|modificaci[oó]n de (?:su |la )?reserva|reserva modificada|buchungs[aä]nderung|ge[aä]nderte buchung/i.test(subject)) return result('modification', 'Booking modification; review without changing existing bookings.');
    if (/review your stay|how was your stay|rate your stay|bewerten sie|wie war ihr aufenthalt|valora tu estancia|opina sobre/i.test(subject)) return result('review_request', 'Review request for an existing stay.');
    if (/check[ -]?in instructions|arrival instructions|online check[ -]?in|instrucciones de (?:llegada|entrada)|anreiseinformationen|check[ -]?in information/i.test(subject)) return result('check_in', 'Arrival instructions for an existing stay.');
    if (/booking reminder|stay reminder|upcoming stay|your stay (?:is approaching|starts)|recordatorio de (?:su |tu )?reserva|su pr[oó]xima estancia|erinnerung|bevorstehender aufenthalt/i.test(subject)) return result('booking_reminder', 'Reminder for an existing accommodation booking.');
    const newBooking = /booking confirmation|reservation confirmation|booking confirmed|reservation confirmed|confirmaci[oó]n de reserva|reserva confirmada|buchungsbest[aä]tigung|reservierungsbest[aä]tigung/i.test(subject);
    if (!newBooking && /payment receipt|payment (?:received|confirmation)|refund|credit processed|voucher issued|recibo de pago|reembolso|zahlungsbest[aä]tigung|erstattung|gutschrift/i.test(subject)) return result('financial', 'Standalone accommodation payment, credit or refund notification.');
    if (!newBooking && /ofertas|descuentos|angebote|rabatt|newsletter/i.test(subject)) return result('promotion', 'Accommodation marketing without a new booking confirmation.');
  }

  if (input.cancelled || types.some(type => /Cancelled$/.test(type)) || /\b(?:cancellation (?:notice|confirmation)|(?:flight|booking|reservation).{0,50}cancell?ed)\b/i.test(subject) || /\byour (?:flight|booking|reservation).{0,60}(?:has been|is|was) cancell?ed\b/i.test(opening)) return result('cancellation', 'Cancellation notice; review original email.');
  if (/\b(?:schedule change|flight (?:change|disruption)|updated itinerary|new flight times?|rescheduled|(?:flight|departure|arrival).{0,35}(?:changed|change|delayed))\b/i.test(subject) || /\byour flight.{0,60}(?:has been (?:rescheduled|changed|delayed)|schedule has changed)|\b(?:change to|changed the schedule of) your flight\b/i.test(opening)) return result('schedule_change', 'Schedule update; no booking is created or changed.');
  if (types.includes('BoardingPass') || /\bboarding pass(?:es)?\b/i.test(subject) || /\b(?:attached (?:is |are )?(?:your )?boarding|your boarding pass(?:es)? (?:is|are|attached|ready)|download your boarding|here (?:is|are).{0,30}boarding pass(?:es)?)\b/i.test(opening)) return result('boarding_pass', 'Boarding document for an existing booking.');
  if (/\b(?:check[ -]?in (?:is |now |has |opens|open|reminder|available|confirmation)|time to check[ -]?in|(?:ready|remember) to check[ -]?in)\b/i.test(subject) || /\byou can now check[ -]?in\b|\bonline check[ -]?in is (?:now )?open\b/i.test(opening)) return result('check_in', 'Check-in reminder for an existing booking.');
  if (/\b(?:(?:add|buy|choose|select|reserve|upgrade|extra|purchase).{0,30}(?:seats?|baggage|bags?|upgrade|priority)|(?:seat|baggage|upgrade|priority) (?:offer|purchase|confirmation))\b/i.test(subject)) return result('ancillary', 'Seat, baggage or upgrade message.');
  const confirmation = /\b(?:(?:booking|reservation|flight|ticket).{0,25}(?:confirm(?:ation|ed)?|receipt)|(?:confirm(?:ation|ed)?).{0,25}(?:booking|reservation|flight)|(?:your|travel|flight) itinerary|e-ticket(?: receipt)?)\b/i;
  const promotional = /\b(?:flash sale|special offers?|exclusive offers?|discount|promo(?:tional)?|sale ends|last chance|save \d+%|\d+% off|cheap flights|deals|black friday|cyber monday|book now|limited.time offer|discover|explore|fly to|inspiration|newsletter|sale|offers?)\b/i;
  const explicitConfirmation = /confirmaci[oó]n de (?:reserva|alojamiento)|reserva confirmada|buchungsbest[aä]tigung|reservierungsbest[aä]tigung|buchung best[aä]tigt/i.test(subject) || confirmation.test(subject) || /^itinerary$/i.test(subject) || /\byour (?:booking|reservation|flight) (?:is |has been )?confirmed\b|\byour (?:booking|reservation) confirmation (?:is )?(?:attached|enclosed)\b/i.test(opening);
  const financial = /\b(?:(?:wizz\s+)?credit\s+(?:processed|processing|issued|credited)|refund(?:\s+(?:processed|confirmation|issued|completed))?|voucher\s+(?:is\s+)?(?:issued|issuance|confirmation|ready|available)|account\s+(?:balance|(?:has\s+been\s+)?credited)|balance\s+(?:update|notification)|payment\s+(?:receipt|received|confirmation|successful|processed)|receipt\s+for\s+(?:your\s+)?payment)\b/i;
  const newItinerary = (lodging && (input.accommodationCount ?? 0) > 0) || types.includes('LodgingReservation') || types.includes('FlightReservation') || input.flightCount > 0 || /\b(?:departure|departing).{0,80}\b\d{1,2}:\d{2}\b/i.test(opening);
  const clearBookingSubject = /\b(?:booking|reservation)\s+(?:confirmation|confirmed)|\b(?:your|flight|travel) itinerary|\be-ticket/i.test(subject);
  const paymentReceipt = /\bpayment\s+(?:receipt|received|confirmation|successful|processed)|receipt\s+for\s+(?:your\s+)?payment\b/i.test(subject);
  if ((financial.test(subject) && !clearBookingSubject && !(newItinerary && (explicitConfirmation || paymentReceipt))) || (!explicitConfirmation && financial.test(opening.slice(0, 450)) && !newItinerary)) return result('financial', 'Standalone credit, refund, voucher, account or payment notification; no new booking.');
  if (!explicitConfirmation && (promotional.test(subject) || (promotional.test(opening.slice(0, 450)) && /unsubscribe|marketing|newsletter/i.test(body)))) return result('promotion', 'Promotional content without a confirmation subject.');
  if (explicitConfirmation || types.includes('LodgingReservation') || types.includes('FlightReservation') || input.flightCount > 0) return result('booking_confirmation', 'Confirmation subject, itinerary or reservation metadata found.');
  if (lodging && /check[ -]?in|check[ -]?out|anreise|abreise|fecha de entrada|fecha de salida/i.test(opening) && /reservation|booking|reserva|buchung|reservierung/i.test(subject + ' ' + opening)) return result('potential_booking', 'Possible accommodation confirmation; review the stay details.');
  const airlineContext = /ryanair|wizz\s*air|wizzair|aegean|airline|flight|itinerary/i.test(`${input.from} ${subject} ${opening}`);
  const reference = /\b(?:booking|reservation|confirmation)\s*(?:reference|number|code)|\bPNR\b/i.test(opening);
  const travelDetails = /\b(?:departure|arrival|departing|arriving|flight number|itinerary)\b/i.test(opening);
  if (airlineContext && (reference || /\byour (?:booking|reservation)|booking details|travel documents/i.test(subject) || (travelDetails && /\b\d{1,2}:\d{2}\b/.test(opening)))) return result('potential_booking', 'Possible confirmation; itinerary needs review.');
  return result('other', 'No convincing booking-confirmation evidence.');
}

export function isBookingEmail(classification: EmailClassification | undefined): boolean {
  return classification?.kind === 'booking_confirmation' || classification?.kind === 'potential_booking';
}

export function canImportEmail(classification: EmailClassification | undefined): boolean {
  return classification?.kind === 'booking_confirmation';
}

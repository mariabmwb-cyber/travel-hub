"use client";

import { useMemo, useState } from "react";
import { bookingIdentity, legacyBookingIdentity } from "../../lib/booking-identity";
import { isGmailSourceDuplicate } from "../../lib/gmail-import-error";
import { supabase } from "../../lib/supabase";
import { classifyEmail, isBookingEmail, canImportEmail, type EmailClassification } from "../../lib/gmail-classification";
import GmailDiagnosticExport from "./GmailDiagnosticExport";
import { airportTimeZone, resolveFlightTime } from '../../lib/flight-times';
import { isCompleteFlight, isUpcomingImportableFlight } from '../../lib/flight-discovery';
import GmailBookingReview from './GmailBookingReview';
import { bookingImportStatus, type PersistedGmailBooking } from '../../lib/gmail-import-status';
import type { ParsingAssessment } from '../../lib/gmail-booking-review';

type FlightBooking = {
  cancelled?: boolean;
  departureLocalTime?: string | null;
  arrivalLocalTime?: string | null;
  airline: string | null;
  flightNumber: string | null;
  departureAirport: string | null;
  arrivalAirport: string | null;
  departureTime: string | null;
  arrivalTime: string | null;
  reservationNumber: string | null;
};

type GmailMessage = {
  parsingAssessment?: ParsingAssessment;
  classification?: EmailClassification;
  marketing?: boolean;
  id: string;
  threadId?: string | null;
  subject: string;
  from: string;
  date: string;
  cancelled?: boolean;
  flightBookings?: FlightBooking[];
};

type TripChoice = { id: string; destination: string; dates: string };
type FlightCandidate = { key: string; message: GmailMessage; flight: FlightBooking };

type Props = { trips: TripChoice[]; onImported?: () => void };

function gmailLink(message: GmailMessage) {
  return `https://mail.google.com/mail/u/0/#all/${message.threadId || message.id}`;
}

function messageClassification(message: GmailMessage): EmailClassification {
  return message.classification ?? classifyEmail({ from: message.from, subject: message.subject, body: "", flightCount: message.flightBookings?.length ?? 0, cancelled: message.cancelled });
}

function displayTime(value: string | null) {
  if (!value) return "Not specified";
  return value.replace("T", " ").slice(0, 16);
}

function bookingKey(message: GmailMessage, flight: FlightBooking) {
  return bookingIdentity(message.id, flight);
}

export default function GmailBookingSearch({ trips, onImported }: Props) {
  const [diagnosticsAvailable, setDiagnosticsAvailable] = useState(false);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [ignored, setIgnored] = useState<FlightCandidate[]>([]);
  const [showIgnored, setShowIgnored] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<GmailMessage[]>([]);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState("");
  const [selectedTrips, setSelectedTrips] = useState<Record<string, string>>({});
  const [importing, setImporting] = useState<string | null>(null);
  const [imported, setImported] = useState<string[]>([]);
  const [existing, setExisting] = useState<string[]>([]);
  const [persistedBookings, setPersistedBookings] = useState<PersistedGmailBooking[]>([]);

  const futureFlights = useMemo(() => {
    const today = new Date();
    const todayLocal = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    const candidates: FlightCandidate[] = [];
    const seen = new Set<string>();
    for (const message of messages) {
      if (!canImportEmail(messageClassification(message))) continue;
      for (const flight of message.flightBookings ?? []) {
        const key = bookingKey(message, flight);
        if (!isUpcomingImportableFlight(flight, messageClassification(message), todayLocal) || seen.has(key)) continue;
        seen.add(key);
        const cancellation = messages.some(other => other.flightBookings?.some(item => (item.cancelled || other.cancelled) && bookingKey(other, item) === key));
        candidates.push({ key, message, flight: { ...flight, cancelled: flight.cancelled || cancellation } });
      }
    }
    return candidates.sort((a, b) => (a.flight.departureTime ?? "").localeCompare(b.flight.departureTime ?? ""));
  }, [messages]);

  async function refreshImportedBookings(userId: string) {
    const rows: PersistedGmailBooking[] = [];
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await supabase.from('bookings')
        .select('source_item_id,source_url,notes,start_at,end_at,departure_location,arrival_location,provider,trip_id')
        .eq('user_id', userId).eq('source_type', 'gmail').order('id').range(offset, offset + 499);
      if (error) throw error;
      rows.push(...(data ?? []));
      if ((data?.length ?? 0) < 500) break;
    }
    setPersistedBookings(rows);
    setExisting(rows.map(row => row.source_item_id).filter((id): id is string => !!id));
  }

  async function reviewedImported(sourceIds: string[]) {
    setExisting(current => [...new Set([...current, ...sourceIds])]);
    onImported?.();
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (session) await refreshImportedBookings(session.user.id);
    } catch { setError('Import succeeded. Search again to refresh persisted import status.'); }
  }

  async function searchBookings(pageToken?: string) {
    setLoading(true);
    setError("");
    if (!pageToken) setSearched(false);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Please sign in to Travel Hub.");
      const response = await fetch(`/api/gmail/messages${pageToken ? `?pageToken=${encodeURIComponent(pageToken)}` : ""}`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Failed to search Gmail.");
      setDiagnosticsAvailable(result.diagnosticsAvailable === true);
      const fetched = (result.messages ?? []) as GmailMessage[];
      setMessages(current => pageToken ? [...current, ...fetched.filter(message => !current.some(old => old.id === message.id))] : fetched);
      setNextPageToken(result.nextPageToken ?? null);
      const { data: ignoredRows, error: ignoredError } = await supabase.from("gmail_ignored_bookings").select("snapshot").eq("user_id", session.user.id);
      if (ignoredError) throw ignoredError;
      setIgnored((ignoredRows ?? []).map(row => row.snapshot as FlightCandidate));
      setImported([]);
      setExisting([]);
      setSearched(true);
      await refreshImportedBookings(session.user.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed.");
    } finally {
      setLoading(false);
    }
  }

  async function importFlight(candidate: FlightCandidate) {
    const tripId = selectedTrips[candidate.key];
    if (!tripId) { setError("Choose a trip before importing."); return; }
    if (!canImportEmail(messageClassification(candidate.message)) || !isCompleteFlight(candidate.flight) || candidate.flight.cancelled || candidate.message.cancelled) return;
    setImporting(candidate.key);
    setError("");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Please sign in again.");
      const flight = candidate.flight;
      const departure = resolveFlightTime(flight.departureTime, flight.departureAirport);
      const arrival = resolveFlightTime(flight.arrivalTime, flight.arrivalAirport);
      const sourceId = candidate.key;
      const { data: duplicate, error: duplicateError } = await supabase
        .from("bookings").select("id")
        .eq("user_id", session.user.id)
        .eq("source_type", "gmail")
        .eq("source_item_id", sourceId).limit(1);
      if (duplicateError) throw duplicateError;
      if (duplicate?.length) { setExisting((current) => [...current, sourceId]); return; }
      const { error: insertError } = await supabase.from("bookings").insert({
        user_id: session.user.id,
        trip_id: tripId,
        booking_type: "flight",
        title: `${flight.departureAirport ?? "Departure"} → ${flight.arrivalAirport ?? "Arrival"}`,
        provider: flight.airline,
        confirmation_number: flight.reservationNumber,
        status: "confirmed",
        start_at: departure.utc,
        end_at: arrival.utc,
        departure_location: flight.departureAirport,
        arrival_location: flight.arrivalAirport,
        location: flight.arrivalAirport,
        notes: `Flight ${flight.flightNumber ?? "unknown"}. Airport local times in original email: departure ${displayTime(flight.departureTime)} (${departure.timeZone ?? 'zone unknown'}), arrival ${displayTime(flight.arrivalTime)} (${arrival.timeZone ?? 'zone unknown'}). ${[departure.reason, arrival.reason].filter(Boolean).join('; ')}`,
        source_type: "gmail",
        source_item_id: sourceId,
        source_url: gmailLink(candidate.message),
      });
      if (insertError) {
        if (!isGmailSourceDuplicate(insertError)) throw new Error(insertError.message);
        setExisting((current) => [...current, sourceId]);
        return;
      }
      setImported((current) => [...current, sourceId]);
      onImported?.();
      await refreshImportedBookings(session.user.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import failed.");
    } finally {
      setImporting(null);
    }
  }

  async function toggleIgnored(candidate: FlightCandidate, ignore: boolean) {
    setBusy(true); setError("");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Please sign in again.");
      const result = ignore
        ? await supabase.from("gmail_ignored_bookings").upsert({ user_id: session.user.id, source_item_id: candidate.key, snapshot: candidate })
        : await supabase.from("gmail_ignored_bookings").delete().eq("user_id", session.user.id).eq("source_item_id", candidate.key);
      if (result.error) throw result.error;
      setIgnored(current => ignore ? [...current.filter(item => item.key !== candidate.key), candidate] : current.filter(item => item.key !== candidate.key));
      if (!ignore) setMessages(current => current.some(item => item.id === candidate.message.id) ? current : [...current, candidate.message]);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to update ignored bookings."); }
    finally { setBusy(false); }
  }

  const reviewMessages = messages.filter(message => isBookingEmail(messageClassification(message)) && (!message.flightBookings?.length || message.flightBookings.some(flight => !isCompleteFlight(flight))));
  const excludedMessages = messages.filter(message => !isBookingEmail(messageClassification(message)));

  return (
    <div className="mt-4">
      <button type="button" onClick={() => searchBookings()} disabled={loading}
        className="rounded-lg bg-[#24483e] px-4 py-2 text-sm text-white disabled:opacity-50">
        {loading ? "Searching…" : "Find upcoming flights"}
      </button>
      {error && <p role="alert" className="mt-2 text-xs text-red-700">{error}</p>}
      {searched && (
        <div className="mt-3 space-y-3">
          <p className="text-xs text-gray-600">
            {futureFlights.length} upcoming flight{futureFlights.length === 1 ? "" : "s"} recognized in {messages.length} searched emails. {nextPageToken ? "More emails are available." : "All matching emails searched."}
          </p>
          {futureFlights.length === 0 && <p className="text-xs text-gray-500">No upcoming flights recognized. Review unrecognized emails below or continue searching older emails.</p>}
          <button type="button" onClick={() => setShowIgnored(!showIgnored)} className="text-xs text-blue-700 underline">{showIgnored ? "Show upcoming" : `View ignored (${ignored.length})`}</button>
          {(showIgnored ? ignored : futureFlights.filter(candidate => !ignored.some(item => item.key === candidate.key))).map((candidate) => {
            const { flight, message, key } = candidate;
            const done = imported.includes(key) || existing.includes(key) || existing.includes(legacyBookingIdentity(message.id, flight));
            return (
              <div key={key} className="rounded-xl border border-gray-200 bg-white p-3 text-sm">
                <p className="font-semibold text-gray-900">✈️ {flight.departureAirport ?? "Unknown"} → {flight.arrivalAirport ?? "Unknown"}</p>
                <p className="mt-1 text-xs text-gray-600">{flight.airline ?? "Airline unknown"}{flight.flightNumber ? ` · ${flight.flightNumber}` : ""}</p>
                <p className="mt-2 text-xs text-gray-700">Departure: {displayTime(flight.departureTime)}</p>
                <p className="text-xs text-gray-700">Arrival: {displayTime(flight.arrivalTime)}</p>
                <p className="text-xs text-gray-500">Airport local times: {airportTimeZone(flight.departureAirport) ?? 'departure zone unknown'} / {airportTimeZone(flight.arrivalAirport) ?? 'arrival zone unknown'}. Unknown or ambiguous conversions remain in notes.</p>
                <a href={gmailLink(message)} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-xs text-blue-700 underline">Original email</a>
                {showIgnored ? <button type="button" disabled={busy} onClick={() => toggleIgnored(candidate, false)} className="ml-3 text-xs underline">Restore</button> : <button type="button" disabled={busy} onClick={() => toggleIgnored(candidate, true)} className="ml-3 text-xs underline">Ignore</button>}
                {(flight.cancelled || message.cancelled) && <p className="mt-2 text-xs text-red-700">Cancellation detected. Import disabled; review the original email.</p>}
                {showIgnored ? null : done ? (
                  <p className="mt-3 text-xs font-semibold text-green-800">Already imported</p>
                ) : (
                  <div className="mt-3 space-y-2">
                    <label htmlFor={`trip-${key}`} className="block text-xs font-medium text-gray-700">Add to trip</label>
                    <select id={`trip-${key}`} value={selectedTrips[key] ?? ""}
                      onChange={(event) => setSelectedTrips((current) => ({ ...current, [key]: event.target.value }))}
                      className="w-full rounded-lg border border-gray-300 bg-white p-2 text-xs">
                      <option value="">Choose a trip…</option>
                      {trips.map((trip) => <option key={trip.id} value={trip.id}>{trip.destination} · {trip.dates}</option>)}
                    </select>
                    <button type="button" disabled={!selectedTrips[key] || importing !== null || flight.cancelled || message.cancelled || !canImportEmail(messageClassification(message))}
                      onClick={() => importFlight(candidate)}
                      className="rounded-lg bg-[#24483e] px-3 py-2 text-xs text-white disabled:opacity-50">
                      {importing === key ? "Importing…" : "Confirm import"}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
          {nextPageToken && <button type="button" disabled={loading} onClick={() => searchBookings(nextPageToken)} className="rounded-lg border px-3 py-2 text-xs">{loading ? "Searching..." : "Search older emails"}</button>}
          <details className="text-xs">
            <summary>Review unrecognized or undated emails ({reviewMessages.length})</summary>
            {reviewMessages.map(message => <div key={message.id} className="mt-3 rounded-lg border border-gray-100 p-2">
              <a href={gmailLink(message)} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline">{message.subject || 'No subject'}</a> — {message.from}{message.cancelled ? ' (cancellation detected)' : ''}{message.marketing ? ' (likely promotion)' : ''}
              <p className="mt-1 text-gray-500">{messageClassification(message).reason}</p>
              {!message.flightBookings?.length && <p className="mt-1 text-gray-600">No complete flight segments recognized. Review and complete the booking below.</p>}
              <GmailBookingReview messageId={message.id} assessment={message.parsingAssessment} importStatus={bookingImportStatus(message, persistedBookings, message.parsingAssessment)} trips={trips} onComplete={reviewedImported} />
            </div>)}
          </details>
          <details className="text-xs">
            <summary>Other messages and diagnostics ({excludedMessages.length})</summary>
            <p className="mt-2 text-gray-600">Promotions, boarding passes, reminders and notices are kept here for review. These messages never create or update bookings.</p>
            {excludedMessages.map(message => <div key={message.id} className="mt-3 rounded-lg border border-gray-100 p-2">
              <a href={gmailLink(message)} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline">{message.subject || 'No subject'}</a>
              <p>{messageClassification(message).kind.replaceAll('_', ' ')}: {messageClassification(message).reason}</p>
              {diagnosticsAvailable && /wizzair\.|aegeanair\./i.test(message.from) && <GmailDiagnosticExport messageId={message.id} />}
            </div>)}
          </details>
          <p className="text-xs text-gray-500">Times are shown as written in the airline email. Known airport timezones are converted independently for storage; no offset is guessed for unknown airports. Hotel/train recognition is not yet available.</p>
        </div>
      )}
    </div>
  );
}

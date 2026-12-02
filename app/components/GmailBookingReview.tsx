"use client";

import { useId, useRef, useState } from 'react';
import BookingReviewDialog from './BookingReviewDialog';
import { bookingImportStatus, persistedFlight, type ImportStatus } from '../../lib/gmail-import-status';
import { tripDateWarning } from '../../lib/trip-presentation';
import { supabase } from '../../lib/supabase';
import { airportTimeZone } from '../../lib/flight-times';
import { emptySegment, validateReviewSegments, type ParsingAssessment, type SegmentDraft } from '../../lib/gmail-booking-review';

type Props = {
  messageId: string; autoOpen?: boolean; onDismiss?: () => void; sourceUrl?: string; noticeLinks?: { label: string; url: string }[]; assessment?: ParsingAssessment; initialTripId?: string; selectedEmail?: boolean;
  importStatus?: ImportStatus;
  trips: { id: string; destination: string; dates: string }[];
  onComplete: (sourceIds: string[]) => void;
};

export default function GmailBookingReview({ messageId, assessment, trips, onComplete, importStatus, initialTripId = '', selectedEmail = false, autoOpen = false, onDismiss, sourceUrl, noticeLinks = [] }: Props) {
  const status = importStatus ?? bookingImportStatus({ id: messageId }, [], assessment);
  const starting = status.remaining.length ? status.remaining.map(segment => ({ ...segment.values })) : [emptySegment()];
  const [open, setOpen] = useState(autoOpen && status.state !== 'complete' && !assessment?.blocked);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [baseline, setBaseline] = useState(() => autoOpen ? JSON.stringify({ segments: starting, tripId: initialTripId }) : '');
  const [segments, setSegments] = useState<SegmentDraft[]>(() => autoOpen ? starting : []);
  const [tripId, setTripId] = useState(autoOpen ? initialTripId : '');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [result, setResult] = useState<{ imported: number; existing: number } | null>(null);

  const dateWarning = tripDateWarning(trips.find(trip => trip.id === tripId), segments.flatMap(segment => [segment.departureDate, segment.arrivalDate]));
  const dirty = open && baseline !== JSON.stringify({ segments, tripId });
  const closeReview = () => {
    if (busy || (dirty && !window.confirm('Discard unsaved changes to this booking?'))) return;
    dialog.current?.close(); setOpen(false); setSegments([]); setTripId(''); setConfirmed(false); setErrors([]); onDismiss?.();
  };
  const change = (index: number, key: keyof SegmentDraft, value: string) => {
    setSegments(current => current.map((segment, position) => position === index ? { ...segment, [key]: value } : segment));
    setConfirmed(false); setErrors([]);
  };
  async function confirmImport(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!assessment || assessment.blocked || busy || result) return;
    const validation = validateReviewSegments(segments);
    const issues = [...validation.errors, ...(!tripId ? ['Choose an existing trip.'] : []), ...(!confirmed ? ['Confirm that you checked the original email.'] : [])];
    setErrors(issues);
    if (issues.length) return;
    setBusy(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Please sign in again.');
      const response = await fetch('/api/gmail/review-import', { method: 'POST', headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ messageId, tripId, segments, confirmed: true, selectedEmail }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Import failed.');
      setResult({ imported: data.imported, existing: data.existing });
      dialog.current?.close(); setOpen(false);
      onComplete(data.sourceIds ?? []);
    } catch (error) { setErrors([error instanceof Error ? error.message : 'Import failed.']); }
    finally { setBusy(false); }
  }

  return <div className="mt-3 space-y-2">
    {!autoOpen && <details className="rounded-lg border border-gray-200 p-2">
      <summary className="cursor-pointer font-medium">Parsing assessment ({assessment?.segments.length ?? 0} detected segments)</summary>
      <p className="mt-2 text-gray-500">Extracted server-side from the original Gmail message. Only itinerary fields are shown; no raw email body, passenger details or booking references.</p>
      {!assessment ? <p className="mt-2">Search Gmail again to load the parsing assessment.</p> : !assessment.segments.length ? <p className="mt-2">No reliable segment fields were detected. Add the itinerary from the original email below.</p> : assessment.segments.map((segment, index) => <dl key={index} className="mt-2 rounded border border-gray-100 p-2">
        <dt className="font-semibold">Segment {index + 1}</dt>
        <dd>{segment.values.airline || 'Airline missing'} · {segment.values.flightNumber || 'Flight number missing'}</dd>
        <dd>{segment.values.departureAirport || 'Departure airport missing'} → {segment.values.arrivalAirport || 'Arrival airport missing'}</dd>
        <dd>Departure: {segment.values.departureDate || 'date missing'} {segment.values.departureClock || 'time missing'} {segment.values.departureOffset}</dd>
        <dd>Arrival: {segment.values.arrivalDate || 'date missing'} {segment.values.arrivalClock || 'time missing'} {segment.values.arrivalOffset}</dd>
        <dd className="mt-1 text-amber-800">{segment.missing.length ? `Missing: ${segment.missing.join(', ')}` : 'All required itinerary fields detected.'}</dd>
      </dl>)}
    </details>}
    {assessment?.blocked && <p className="text-red-700">This message cannot create bookings. Cancellation and schedule notices must be handled separately.</p>}
    {status.bookings.length > 0 && <div className="rounded-lg bg-green-50 p-2 text-green-900">
      <p className="font-semibold">Already imported: {status.bookings.length} segment{status.bookings.length === 1 ? '' : 's'}{status.state === 'partial' ? ' - confirmation partially imported' : status.state === 'unknown' ? ' - review any remaining segments' : ''}.</p>
      {status.bookings.map((record, index) => { const flight = persistedFlight(record); return <p key={record.source_item_id ?? index}>{flight.flightNumber || 'Flight'}: {flight.departureAirport || 'Departure'} ? {flight.arrivalAirport || 'Arrival'} {flight.departureDate}</p>; })}
    </div>}
    {result && <p role="status" className="font-semibold text-green-800">{result.imported} segment{result.imported === 1 ? '' : 's'} imported; {result.existing} already imported. Existing bookings were not changed.</p>}
    {!autoOpen && status.state !== 'complete' && <button type="button" disabled={!assessment || assessment.blocked} className="rounded-lg border border-[#24483e] px-3 py-2 font-medium text-[#24483e] disabled:opacity-50" onClick={() => {
      const initial = status.remaining.length ? status.remaining.map(segment => ({ ...segment.values })) : [emptySegment()];
      setSegments(initial); setTripId(initialTripId); setConfirmed(false); setErrors([]); setResult(null);
      setBaseline(JSON.stringify({ segments: initial, tripId: initialTripId })); setOpen(true);
    }}>{status.bookings.length ? 'Review remaining segments' : 'Review & complete booking'}</button>}
    {open && <BookingReviewDialog dialogRef={dialog} titleId={titleId} dirty={dirty} busy={busy} onClose={closeReview}>
      <form onSubmit={confirmImport} noValidate className="booking-review-form">
        <header className="booking-review-header">
          <h2 id={titleId} className="text-lg font-semibold">Review &amp; complete booking</h2>
          <button type="button" disabled={busy} aria-label="Close review" onClick={closeReview} className="min-h-11 rounded-lg border px-3 py-2 disabled:opacity-50">Close</button>
        </header>
        <div className="booking-review-body">
      <a href={sourceUrl || `https://mail.google.com/mail/u/0/#all/${messageId}`} target="_blank" rel="noopener noreferrer" className="mb-3 inline-block py-2 text-[#315b43] underline">Open original confirmation</a>
      {noticeLinks.length > 0 && <div className="planner-notice mb-3"><p className="font-medium">A related booking notice was found. Check it before saving.</p>{noticeLinks.map(notice => <a key={notice.url} href={notice.url} target="_blank" rel="noopener noreferrer" className="block py-2 underline">{notice.label}</a>)}</div>}
      <p>Check the details using airport-local times.</p>
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        {segments.map((segment, index) => <fieldset key={index} className="min-w-0 space-y-3 rounded-xl border border-gray-200 bg-white p-4">
          <legend className="px-1 font-semibold">Flight segment {index + 1}</legend>
          <div className="space-y-3">
            <label>Flight number<input value={segment.flightNumber} maxLength={12} placeholder="A3601" onChange={event => change(index, 'flightNumber', event.target.value)} className="mt-1 w-full rounded border p-2 uppercase" /></label>
            <details><summary className="cursor-pointer py-2">Additional details</summary><label>Airline (optional)<input value={segment.airline} maxLength={100} onChange={event => change(index, 'airline', event.target.value)} className="mt-1 w-full rounded border p-2" /></label></details>
          </div>
          <div className="review-endpoints">
            {(['departure', 'arrival'] as const).map(endpoint => <fieldset key={endpoint} className="space-y-2 rounded border border-gray-100 p-2">
              <legend className="px-1 font-medium capitalize">{endpoint}</legend>
              <label className="block">Airport (IATA code)<input value={segment[`${endpoint}Airport`]} maxLength={3} placeholder="BCN" onChange={event => change(index, `${endpoint}Airport`, event.target.value.toUpperCase())} className="mt-1 w-full rounded border p-2 uppercase" /></label>
              <label className="block">Date<input type="date" value={segment[`${endpoint}Date`]} onChange={event => change(index, `${endpoint}Date`, event.target.value)} className="mt-1 w-full rounded border p-2" /></label>
              <label className="block">Local time<input type="time" value={segment[`${endpoint}Clock`]} onChange={event => change(index, `${endpoint}Clock`, event.target.value)} className="mt-1 w-full rounded border p-2" /></label>
              <p className="text-gray-500">{airportTimeZone(segment[`${endpoint}Airport`]) ?? 'Timezone unknown: supply the airline’s UTC offset below.'}</p>
              <details><summary className="cursor-pointer">UTC offset (if provided by airline)</summary><label className="mt-1 block">Offset, for example +02:00<input value={segment[`${endpoint}Offset`]} maxLength={6} placeholder="+02:00" onChange={event => change(index, `${endpoint}Offset`, event.target.value)} className="mt-1 w-full rounded border p-2" /></label><p className="mt-1 text-gray-500">Leave empty to use the airport timezone. Do not guess an offset.</p></details>
            </fieldset>)}
          </div>
          <button type="button" onClick={() => { setSegments(current => current.filter((_, position) => position !== index)); setConfirmed(false); setErrors([]); }} className="text-red-700 underline">Remove segment</button>
        </fieldset>)}
        <button type="button" disabled={segments.length >= 20} onClick={() => { setSegments(current => [...current, emptySegment()]); setConfirmed(false); setErrors([]); }} className="rounded border bg-white px-3 py-2 disabled:opacity-50">Add flight segment</button>
        <label className="block">Add all segments to trip<select value={tripId} onChange={event => { setTripId(event.target.value); setConfirmed(false); }} className="mt-1 w-full rounded border bg-white p-2"><option value="">Choose an existing trip</option>{trips.map(trip => <option key={trip.id} value={trip.id}>{trip.destination} · {trip.dates}</option>)}</select></label>
        {!trips.length && <p>Create a trip first, then return here to import.</p>}
        {dateWarning && <p role="status" className="planner-notice text-sm">{dateWarning}</p>}
        <label className="flex gap-2"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />I checked the details and these flights are not cancelled.</label>
        {errors.length > 0 && <ul role="alert" className="space-y-1 text-red-700">{errors.map((error, index) => <li key={index}>{error}</li>)}</ul>}
      </fieldset>
        </div>
        <footer className="booking-review-footer">
          <button type="button" disabled={busy} onClick={closeReview} className="min-h-11 rounded-lg border px-4 py-2 disabled:opacity-50">Cancel</button>
          <button type="submit" disabled={busy || !tripId || !confirmed || !segments.length} className="min-h-11 rounded-lg bg-[#24483e] px-4 py-2 text-white disabled:opacity-50">{busy ? 'Importing reviewed segments...' : selectedEmail ? 'Save booking' : 'Confirm import'}</button>
        </footer>
      </form>
    </BookingReviewDialog>}
  </div>;
}

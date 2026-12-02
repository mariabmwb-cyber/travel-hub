"use client";
import { useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { readGmailBookings } from '../../lib/gmail-booking-records';
import { bookingImportStatus, type PersistedGmailBooking } from '../../lib/gmail-import-status';
import { itineraryImportStatus } from '../../lib/itinerary-import';
import type { ItineraryBookingDraft } from '../../lib/itinerary-booking';
import ItineraryBookingReview from './ItineraryBookingReview';
import { accommodationImportStatus } from '../../lib/accommodation-import';
import { canReviewSelectedEmail, relatedBookingNotices } from '../../lib/gmail-search';
import type { ParsingAssessment } from '../../lib/gmail-booking-review';
import type { AccommodationDraft } from '../../lib/accommodation';
import type { FlightBooking } from '../../lib/flight-booking-parser';
import type { EmailClassification } from '../../lib/gmail-classification';
import GmailBookingReview from './GmailBookingReview';
import GmailAccommodationReview from './GmailAccommodationReview';

type Message = { flightBookings?: FlightBooking[]; id: string; threadId?: string | null; subject: string; from: string; date: string; snippet?: string; cancelled?: boolean; detectedKind?: 'flight' | 'accommodation' | 'activity' | 'ground' | null; itineraryDrafts?: { activity: ItineraryBookingDraft; ground: ItineraryBookingDraft }; classification: EmailClassification; parsingAssessment: ParsingAssessment; accommodationBookings?: AccommodationDraft[] };
type Trip = { id: string; destination: string; dates: string };
const emailLink = (message: Message) => `https://mail.google.com/mail/u/0/#all/${message.threadId || message.id}`;
function receivedDate(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString('en-GB', { year: 'numeric', month: 'short', day: 'numeric' }) : 'Date unavailable';
}

/** Intentional mailbox search. Classification assists review, never filters results. */
export default function GmailTripSearch({ trip, trips, onImported }: { trip: Trip; trips: Trip[]; onImported?: () => void }) {
  const [query, setQuery] = useState(''), [submitted, setSubmitted] = useState('');
  const [messages, setMessages] = useState<Message[]>([]), [records, setRecords] = useState<PersistedGmailBooking[]>([]);
  const [pageToken, setPageToken] = useState<string | null>(null), [selected, setSelected] = useState<string | null>(null);
  const [kind, setKind] = useState<'flight' | 'accommodation' | 'activity' | 'ground' | null>(null);
  const [loading, setLoading] = useState(false), [searched, setSearched] = useState(false), [statusReady, setStatusReady] = useState(false), [error, setError] = useState('');
  const selection = useRef<HTMLDivElement>(null);
  const selectedMessage = messages.find(message => message.id === selected);
  async function search(next?: string) {
    const value = next ? submitted : query.trim();
    if (!value || loading) return;
    setLoading(true); setError('');
    if (!next) { setSelected(null); setKind(null); setMessages([]); setPageToken(null); setSearched(false); setStatusReady(false); }
    try {
      const { data: { session } } = await supabase.auth.getSession(); if (!session) throw new Error('Please sign in again.');
      const response = await fetch('/api/gmail/messages', { method: 'POST', headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ q: value, ...(next ? { pageToken: next } : {}) }) });
      const result = await response.json();
      if (!response.ok) throw new Error(response.status === 404 ? 'Connect Gmail in Settings, then return to this trip.' : result.error || 'Gmail search failed.');
      setMessages(current => next ? [...current, ...(result.messages as Message[]).filter(message => !current.some(old => old.id === message.id))] : result.messages ?? []);
      setSubmitted(value); setPageToken(result.nextPageToken ?? null); setSearched(true);
      if (!next) { setRecords(await readGmailBookings(session.user.id)); setStatusReady(true); }
    } catch (error) { setError(error instanceof Error ? error.message : 'Gmail search failed.'); }
    finally { setLoading(false); }
  }
  async function imported() {
    setSelected(null); setKind(null);
    onImported?.(); setStatusReady(false);
    try {
      const { data: { session } } = await supabase.auth.getSession(); if (!session) throw new Error();
      setRecords(await readGmailBookings(session.user.id)); setStatusReady(true);
    } catch { setError('Booking saved. Search again to refresh imported status.'); }
  }
  const noticeMessages = messages.filter(message => ['cancellation', 'schedule_change', 'modification'].includes(message.classification.kind));
  const primary = messages.filter(message => ['booking_confirmation', 'potential_booking'].includes(message.classification.kind)).sort((a, b) => ['booking_confirmation', 'potential_booking'].indexOf(a.classification.kind) - ['booking_confirmation', 'potential_booking'].indexOf(b.classification.kind));
  const other = messages.filter(message => !primary.includes(message) && !noticeMessages.includes(message));
  const related = selectedMessage ? relatedBookingNotices(selectedMessage, messages) : [];
  const cancelledByNotice = related.some(message => message.classification.kind === 'cancellation');
  const noticeLinks = related.map(message => ({ label: message.classification.kind === 'cancellation' ? 'Related cancellation' : 'Related booking change', url: `https://mail.google.com/mail/u/0/#all/${message.threadId || message.id}` }));
  const dismiss = () => { setSelected(null); setKind(null); };
  const row = (message: Message) => {
    const flights = bookingImportStatus(message, records, message.parsingAssessment), hotels = accommodationImportStatus(message, records, message.accommodationBookings?.[0]);
    const generic = (['activity', 'ground'] as const).some(type => itineraryImportStatus(message, records, type, message.itineraryDrafts?.[type]).length > 0);
    const status = generic || hotels.length || flights.state === 'complete' ? 'Already imported' : flights.bookings.length ? 'Partially imported' : '';
    const notice = ['cancellation', 'schedule_change', 'modification'].includes(message.classification.kind);
    return <article key={message.id} className="planner-email-row">
      <div className="min-w-0 flex-1"><h4 className="text-sm font-semibold">{message.subject || 'No subject'}</h4><p className="mt-1 truncate text-xs text-gray-500" title={message.from}>{message.from}</p>{message.snippet && <p className="mt-1 line-clamp-2 text-xs text-gray-500">{message.snippet}</p>}<div className="mt-2 flex flex-wrap gap-2 text-xs"><span className="text-gray-400">{receivedDate(message.date)}</span>{status && <span className="text-[#315b43]">{statusReady ? status : 'Checking import status'}</span>}{notice && <strong className="text-amber-800">{message.classification.kind.replaceAll('_', ' ')}</strong>}</div></div>
      <div className="flex shrink-0 flex-col gap-1"><button type="button" disabled={!statusReady} className="planner-secondary text-xs" onClick={() => { setSelected(message.id); setKind(message.detectedKind ?? null); if (!message.detectedKind) setTimeout(() => { selection.current?.focus(); selection.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 0); }}>{canReviewSelectedEmail(message.classification, message.cancelled) ? 'Review' : 'View message'}</button><a href={emailLink(message)} target="_blank" rel="noopener noreferrer" className="py-2 text-center text-xs text-[#315b43] underline">Original email</a></div>
    </article>;
  };
  return <section className="mt-4 min-w-0 space-y-4" aria-label="Search Gmail for this trip">
    <form onSubmit={event => { event.preventDefault(); void search(); }} className="flex flex-col gap-2 sm:flex-row"><label className="min-w-0 flex-1 text-sm">Search Gmail<input autoFocus type="search" maxLength={1000} value={query} disabled={loading} onChange={event => setQuery(event.target.value)} placeholder="Aegean, hotel Milan, Booking.com..." className="planner-input mt-1" /></label><button type="submit" disabled={loading || !query.trim()} className="planner-primary sm:self-end">{loading ? 'Searching...' : 'Search'}</button></form>
    <p className="text-xs text-gray-500">Choose an email to add to {trip.destination}.</p>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {searched && <p role="status" className="text-xs text-gray-500">{messages.length} matching email{messages.length === 1 ? '' : 's'}{pageToken ? ' · More available' : ''}.</p>}
    {primary.length > 0 && <div className="planner-email-list">{primary.map(row)}</div>}
    {noticeMessages.length > 0 && <details className="planner-notice"><summary className="cursor-pointer py-1 text-sm font-medium">Changes and cancellations ({noticeMessages.length})</summary><p className="my-2 text-xs">Review these notices. Existing bookings are never changed automatically.</p><div className="planner-email-list">{noticeMessages.map(row)}</div></details>}
    {other.length > 0 && <details open={primary.length === 0}><summary className="cursor-pointer py-2 text-sm text-gray-500">Other matching emails ({other.length})</summary><p className="mb-2 text-xs text-gray-500">Unrecognized messages, promotions and reminders remain available here. You can complete an unrecognized confirmation manually.</p><div className="planner-email-list">{other.map(row)}</div></details>}
    {pageToken && <button type="button" disabled={loading} onClick={() => search(pageToken)} className="planner-secondary text-sm">{loading ? 'Loading...' : 'Load more emails'}</button>}
    {selectedMessage && <div ref={selection} tabIndex={-1} className={kind && canReviewSelectedEmail(selectedMessage.classification, selectedMessage.cancelled) && !cancelledByNotice ? '' : 'planner-note-card space-y-3'}>
      {(!kind || !canReviewSelectedEmail(selectedMessage.classification, selectedMessage.cancelled) || cancelledByNotice) && <><h4 className="font-semibold text-sm">{selectedMessage.subject || 'Selected email'}</h4><a href={emailLink(selectedMessage)} target="_blank" rel="noopener noreferrer" className="inline-block py-2 text-sm text-[#315b43] underline">Open original confirmation ↗</a></>}
      {!canReviewSelectedEmail(selectedMessage.classification, selectedMessage.cancelled) || cancelledByNotice ? <><p className="text-sm">{cancelledByNotice ? 'A related cancellation was found. Review the newer notice before adding this booking.' : `This is a ${selectedMessage.classification.kind.replaceAll('_', ' ')} message and cannot create a new booking. Check the original confirmation instead.`}</p>{noticeLinks.map(notice => <a key={notice.url} href={notice.url} target="_blank" rel="noopener noreferrer" className="block py-2 text-sm underline">{notice.label} ↗</a>)}</> : <>
        {!kind && <fieldset><legend className="mb-2 text-sm font-medium">What would you like to add?</legend><div className="flex flex-wrap gap-2">{(['flight', 'accommodation', 'activity', 'ground'] as const).map(type => <button key={type} type="button" onClick={() => setKind(type)} className="planner-secondary">{type === 'flight' ? 'Flights' : type === 'accommodation' ? 'Accommodation' : type === 'activity' ? 'Activity or event' : 'Ground transport'}</button>)}</div></fieldset>}
        {(kind === 'activity' || kind === 'ground') && (itineraryImportStatus(selectedMessage, records, kind, selectedMessage.itineraryDrafts?.[kind]).length ? <p className="font-medium text-[#315b43]">Already imported</p> : <ItineraryBookingReview key={selectedMessage.id + kind} kind={kind} initial={selectedMessage.itineraryDrafts?.[kind]} messageId={selectedMessage.id} sourceUrl={emailLink(selectedMessage)} trips={trips} initialTripId={trip.id} noticeLinks={noticeLinks} onClose={dismiss} onImported={imported} />)}
        {kind === 'flight' && <GmailBookingReview key={`${selectedMessage.id}:flight`} autoOpen onDismiss={dismiss} sourceUrl={emailLink(selectedMessage)} noticeLinks={noticeLinks} messageId={selectedMessage.id} selectedEmail initialTripId={trip.id} assessment={{ ...selectedMessage.parsingAssessment, blocked: !statusReady || !canReviewSelectedEmail(selectedMessage.classification, selectedMessage.cancelled) }} importStatus={bookingImportStatus(selectedMessage, records, selectedMessage.parsingAssessment)} trips={trips} onComplete={imported} />}
        {kind === 'accommodation' && <GmailAccommodationReview key={`${selectedMessage.id}:accommodation`} autoOpen onDismiss={dismiss} sourceUrl={emailLink(selectedMessage)} noticeLinks={noticeLinks} messageId={selectedMessage.id} selectedEmail initialTripId={trip.id} blocked={!statusReady} initial={selectedMessage.accommodationBookings?.[0]} imported={accommodationImportStatus(selectedMessage, records, selectedMessage.accommodationBookings?.[0]).length > 0} trips={trips} onComplete={imported} />}
      </>}
    </div>}
  </section>;
}

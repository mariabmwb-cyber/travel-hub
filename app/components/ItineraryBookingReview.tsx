"use client";
import { useId, useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { emptyItineraryBooking, validateItineraryBooking, type ItineraryBookingDraft, type ItineraryBookingKind } from '../../lib/itinerary-booking';
import { tripDateWarning } from '../../lib/trip-presentation';
import BookingReviewDialog from './BookingReviewDialog';
import ItineraryBookingFields from './ItineraryBookingFields';

type Trip = { id: string; destination: string; dates: string };
export default function ItineraryBookingReview({ kind, initial, messageId, sourceUrl, trips, initialTripId, noticeLinks = [], onClose, onImported, editing }: { kind: ItineraryBookingKind; initial?: ItineraryBookingDraft; messageId?: string; sourceUrl?: string | null; trips: Trip[]; initialTripId: string; noticeLinks?: { label: string; url: string }[]; onClose: () => void; onImported?: (sourceIds: string[]) => void; editing?: { id: string; status: string; onSaved: (booking: unknown) => void } }) {
  const [value, setValue] = useState(() => ({ ...emptyItineraryBooking(kind), ...initial, kind })), [tripId, setTripId] = useState(initialTripId), [confirmed, setConfirmed] = useState(false), [busy, setBusy] = useState(false), [errors, setErrors] = useState<string[]>([]), [status, setStatus] = useState(editing?.status ?? 'confirmed');
  const [baseline] = useState(() => JSON.stringify({ value: { ...emptyItineraryBooking(kind), ...initial, kind }, tripId: initialTripId, status: editing?.status ?? 'confirmed' }));
  const dialog = useRef<HTMLDialogElement>(null), titleId = useId();
  const dirty = baseline !== JSON.stringify({ value, tripId, status });
  const close = () => { if (!busy && (!dirty || window.confirm('Discard unsaved changes?'))) onClose(); };
  const warning = tripDateWarning(trips.find(trip => trip.id === tripId), [value.date, value.arrivalDate]);
  async function save(event: React.FormEvent) {
    event.preventDefault(); if (busy) return;
    const problems = [...validateItineraryBooking(value, kind).errors, ...(!tripId ? ['Choose a trip.'] : []), ...(!editing && !confirmed ? ['Check the original confirmation before saving.'] : [])]; setErrors(problems); if (problems.length) return;
    setBusy(true);
    try {
      const { data: { session } } = await supabase.auth.getSession(); if (!session) throw new Error('Please sign in again.');
      const response = await fetch(editing ? '/api/bookings/details' : '/api/gmail/review-import', { method: editing ? 'PATCH' : 'POST', headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(editing ? { id: editing.id, kind, details: value, status } : { messageId, tripId, bookingType: kind, details: value, confirmed: true, selectedEmail: true }) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error || 'Unable to save booking.');
      if (editing) editing.onSaved(result.booking); else onImported?.(result.sourceIds ?? []);
      onClose();
    } catch (error) { setErrors([error instanceof Error ? error.message : 'Unable to save booking.']); } finally { setBusy(false); }
  }
  return <BookingReviewDialog dialogRef={dialog} titleId={titleId} dirty={dirty} busy={busy} onClose={close}><form className="booking-review-form" onSubmit={save} noValidate><header className="booking-review-header"><h2 id={titleId} className="text-lg font-semibold">{editing ? 'Edit' : 'Review'} {kind === 'activity' ? 'activity or event' : 'ground transport'}</h2><button type="button" className="planner-secondary" disabled={busy} onClick={close}>Close</button></header>
    <div className="booking-review-body space-y-4">{sourceUrl && <a href={sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-block min-h-11 py-2 text-[#315b43] underline">Original confirmation ↗</a>}{noticeLinks.length > 0 && <div className="planner-notice">{noticeLinks.map(notice => <a key={notice.url} href={notice.url} target="_blank" rel="noopener noreferrer" className="block py-2 underline">{notice.label} ↗</a>)}</div>}<fieldset disabled={busy} className="space-y-4 min-w-0"><ItineraryBookingFields value={value} onChange={next => { setValue(next); setConfirmed(false); setErrors([]); }} />
      {!editing && <label className="block">Add to trip<select value={tripId} onChange={event => { setTripId(event.target.value); setConfirmed(false); }} className="planner-input mt-1"><option value="">Choose a trip</option>{trips.map(trip => <option key={trip.id} value={trip.id}>{trip.destination} · {trip.dates}</option>)}</select></label>}
      {warning && <p role="status" className="planner-notice text-sm">{warning}</p>}
      {editing ? <label className="block">Status<select value={status} onChange={event => setStatus(event.target.value)} className="planner-input mt-1">{['planned', 'confirmed', 'cancelled', 'completed'].map(value => <option key={value} value={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}</select></label> : <label className="flex gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />I checked the details and this booking is not cancelled.</label>}
      {errors.length > 0 && <ul role="alert" className="text-sm text-red-700">{errors.map(error => <li key={error}>{error}</li>)}</ul>}
    </fieldset></div><footer className="booking-review-footer"><button type="button" disabled={busy} onClick={close} className="planner-secondary">Cancel</button><button type="submit" disabled={busy || (!editing && !confirmed)} className="planner-primary">{busy ? 'Saving...' : 'Save booking'}</button></footer></form></BookingReviewDialog>;
}

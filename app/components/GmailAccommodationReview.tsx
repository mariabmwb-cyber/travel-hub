"use client";
import { useId, useRef, useState } from 'react';
import { emptyAccommodation, validateAccommodation, type AccommodationDraft } from '../../lib/accommodation';
import { tripDateWarning } from '../../lib/trip-presentation';
import { supabase } from '../../lib/supabase';
import AccommodationFields from './AccommodationFields';
import BookingReviewDialog from './BookingReviewDialog';

export default function GmailAccommodationReview({ messageId, initial, imported, blocked, trips, onComplete, initialTripId = '', selectedEmail = false, autoOpen = false, onDismiss, sourceUrl, noticeLinks = [] }: { messageId: string; autoOpen?: boolean; onDismiss?: () => void; sourceUrl?: string; noticeLinks?: { label: string; url: string }[]; initialTripId?: string; selectedEmail?: boolean; initial?: AccommodationDraft; imported: boolean; blocked?: boolean; trips: { id: string; destination: string; dates: string }[]; onComplete: (sourceIds: string[]) => void }) {
  const [open, setOpen] = useState(autoOpen && !imported && !blocked), [value, setValue] = useState(() => ({ ...emptyAccommodation(), ...initial })), [tripId, setTripId] = useState(autoOpen ? initialTripId : ''), [confirmed, setConfirmed] = useState(false), [busy, setBusy] = useState(false), [errors, setErrors] = useState<string[]>([]), [baseline, setBaseline] = useState(() => autoOpen ? JSON.stringify({ value: { ...emptyAccommodation(), ...initial }, tripId: initialTripId }) : '');
  const dialog = useRef<HTMLDialogElement>(null), titleId = useId();
  const dateWarning = tripDateWarning(trips.find(trip => trip.id === tripId), [value.checkInDate, value.checkOutDate]);
  const dirty = baseline !== JSON.stringify({ value, tripId });
  const close = () => { if (busy || (dirty && !window.confirm('Discard unsaved changes to this booking?'))) return; setOpen(false); onDismiss?.(); };
  async function submit(event: React.FormEvent) {
    event.preventDefault(); if (busy || blocked || imported) return;
    const issues = [...validateAccommodation(value).errors, ...(!tripId ? ['Choose an existing trip.'] : []), ...(!confirmed ? ['Check the original email and confirm the details.'] : [])]; setErrors(issues); if (issues.length) return;
    setBusy(true);
    try {
      const { data: { session } } = await supabase.auth.getSession(); if (!session) throw new Error('Please sign in again.');
      const response = await fetch('/api/gmail/review-import', { method: 'POST', headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ messageId, tripId, bookingType: 'accommodation', accommodation: value, confirmed: true, selectedEmail }) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error || 'Import failed.');
      setOpen(false); onComplete(result.sourceIds ?? []);
    } catch (error) { setErrors([error instanceof Error ? error.message : 'Import failed.']); } finally { setBusy(false); }
  }
  return <div className="mt-3 space-y-2">
    {!autoOpen && <details><summary className="cursor-pointer">Accommodation parsing assessment</summary><dl className="mt-2 space-y-1">{(['propertyName', 'city', 'address', 'checkInDate', 'checkOutDate', 'checkInTime', 'checkOutTime'] as const).map(key => <div key={key}><dt className="inline font-medium">{({ propertyName: 'Property', city: 'City', address: 'Address', checkInDate: 'Check-in date', checkOutDate: 'Check-out date', checkInTime: 'Check-in time', checkOutTime: 'Check-out time' })[key]}: </dt><dd className="inline">{initial?.[key] || 'Not detected'}</dd></div>)}</dl><p className="mt-2">Missing required fields: {(['propertyName', 'checkInDate', 'checkOutDate'] as const).filter(key => !initial?.[key]).join(', ') || 'none'}. Check the original email; automatic recognition may be incomplete.</p></details>}
    {imported ? <p className="font-semibold text-green-800">Already imported</p> : !autoOpen && <button type="button" disabled={blocked} className="rounded-lg border border-[#24483e] px-3 py-2 text-[#24483e] disabled:opacity-50" onClick={() => { const next = { ...emptyAccommodation(), ...initial }; setValue(next); setTripId(initialTripId); setConfirmed(false); setErrors([]); setBaseline(JSON.stringify({ value: next, tripId: initialTripId })); setOpen(true); }}>Review &amp; complete accommodation</button>}
    {open && <BookingReviewDialog dialogRef={dialog} titleId={titleId} dirty={dirty} busy={busy} onClose={close}><form onSubmit={submit} noValidate className="booking-review-form">
      <header className="booking-review-header"><h2 id={titleId} className="text-lg font-semibold">Review accommodation booking</h2><button type="button" aria-label="Close review" className="planner-secondary" disabled={busy} onClick={close}>Close</button></header>
      <div className="booking-review-body"><a href={sourceUrl || `https://mail.google.com/mail/u/0/#all/${messageId}`} target="_blank" rel="noopener noreferrer" className="mb-3 inline-block py-2 text-[#315b43] underline">Open original confirmation</a>{noticeLinks.length > 0 && <div className="planner-notice mb-3"><p className="font-medium">Check related booking notices before saving.</p>{noticeLinks.map(notice => <a key={notice.url} href={notice.url} target="_blank" rel="noopener noreferrer" className="block py-2 underline">{notice.label}</a>)}</div>}<p>Check the property and dates. Leave unknown details blank.</p><fieldset disabled={busy} className="space-y-4 min-w-0"><AccommodationFields compact={selectedEmail} value={value} onChange={next => { setValue(next); setConfirmed(false); setErrors([]); }} /><label className="block">Add to trip<select value={tripId} onChange={event => { setTripId(event.target.value); setConfirmed(false); }} className="mt-1 w-full rounded border p-2"><option value="">Choose an existing trip</option>{trips.map(trip => <option key={trip.id} value={trip.id}>{trip.destination} · {trip.dates}</option>)}</select></label>{dateWarning && <p role="status" className="planner-notice text-sm">{dateWarning}</p>}<label className="flex gap-2"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />I checked the details and this stay is not cancelled.</label>{errors.length > 0 && <ul role="alert" className="text-red-700">{errors.map(error => <li key={error}>{error}</li>)}</ul>}</fieldset></div>
      <footer className="booking-review-footer"><button type="button" className="planner-secondary" disabled={busy} onClick={close}>Cancel</button><button type="submit" disabled={busy || !tripId || !confirmed} className="min-h-11 rounded-lg bg-[#24483e] px-4 py-2 text-white disabled:opacity-50">{busy ? 'Importing...' : selectedEmail ? 'Save booking' : 'Confirm import'}</button></footer>
    </form></BookingReviewDialog>}
  </div>;
}

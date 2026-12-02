"use client";
import { useId, useRef, useState } from 'react';
import { validateAccommodation, type AccommodationDraft } from '../../lib/accommodation';
import { supabase } from '../../lib/supabase';
import AccommodationFields from './AccommodationFields';
import BookingReviewDialog from './BookingReviewDialog';
export default function AccommodationEditor({ id, initial, status: initialStatus, legacy, onClose, onSaved }: { id: string; initial: AccommodationDraft; status: string; legacy?: boolean; onClose: () => void; onSaved: (row: unknown) => void }) {
  const [value, setValue] = useState(initial), [busy, setBusy] = useState(false), [errors, setErrors] = useState<string[]>([]);
  const [status, setStatus] = useState(initialStatus);
  const dialog = useRef<HTMLDialogElement>(null), titleId = useId();
  const dirty = status !== initialStatus || JSON.stringify(value) !== JSON.stringify(initial);
  const close = () => { if (!busy && (!dirty || window.confirm('Discard unsaved changes to this booking?'))) onClose(); };
  async function save(event: React.FormEvent) {
    event.preventDefault(); if (busy) return;
    const validation = validateAccommodation(value); setErrors(validation.errors); if (validation.errors.length) return;
    setBusy(true);
    try {
      const { data: { session } } = await supabase.auth.getSession(); if (!session) throw new Error('Please sign in again.');
      const response = await fetch('/api/bookings/accommodation', { method: 'PATCH', headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ id, accommodation: value, status }) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error || 'Save failed.'); onSaved(result.booking); onClose();
    } catch (error) { setErrors([error instanceof Error ? error.message : 'Save failed.']); } finally { setBusy(false); }
  }
  return <BookingReviewDialog dialogRef={dialog} titleId={titleId} dirty={dirty} busy={busy} onClose={close}><form onSubmit={save} noValidate className="booking-review-form"><header className="booking-review-header"><h2 id={titleId} className="text-lg font-semibold">Edit accommodation</h2><button type="button" className="planner-secondary" disabled={busy} onClick={close}>Close</button></header><div className="booking-review-body">{legacy && <p className="mb-3 text-amber-800">This older booking stored timestamps. Dates retain the previous browser-local display; check them against the hotel confirmation before saving as calendar dates. Enter times only if confirmed by the hotel.</p>}<fieldset disabled={busy} className="space-y-4 min-w-0"><AccommodationFields compact value={value} onChange={setValue} /><label className="block">Status<select className="mt-1 w-full rounded border p-2" value={status} onChange={event => setStatus(event.target.value)}><option value="planned">Planned</option><option value="confirmed">Confirmed</option><option value="cancelled">Cancelled</option><option value="completed">Completed</option></select></label>{errors.length > 0 && <ul role="alert" className="text-red-700">{errors.map(error => <li key={error}>{error}</li>)}</ul>}</fieldset></div><footer className="booking-review-footer"><button type="button" className="planner-secondary" disabled={busy} onClick={close}>Cancel</button><button disabled={busy} type="submit" className="rounded bg-[#24483e] px-4 py-2 text-white">{busy ? 'Saving...' : 'Save accommodation'}</button></footer></form></BookingReviewDialog>;
}

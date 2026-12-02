"use client";
import { useId, useRef, useState, type ReactNode } from 'react';
import BookingReviewDialog from './BookingReviewDialog';
import AccommodationFields from './AccommodationFields';
import { tripDateWarning } from '../../lib/trip-presentation';
import type { AccommodationDraft } from '../../lib/accommodation';

type BookingForm = { booking_type: string; title: string; provider: string; confirmation_number: string; status: string; start_at: string; end_at: string; location: string; departure_location: string; arrival_location: string; price: string; currency: string; notes: string; source_url: string };
type EventForm = { title: string; event_date: string; start_time: string; end_time: string; location: string; notes: string; url: string };
function EntryDialog({ title, dirty, busy, onClose, onSave, children }: { title: string; dirty: boolean; busy: boolean; onClose: () => void; onSave: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null), titleId = useId();
  const close = () => { if (!busy && (!dirty || window.confirm('Discard unsaved changes?'))) onClose(); };
  return <BookingReviewDialog dialogRef={dialog} titleId={titleId} dirty={dirty} busy={busy} onClose={close}><form onSubmit={event => { event.preventDefault(); onSave(); }} className="booking-review-form"><header className="booking-review-header"><h2 id={titleId} className="text-lg font-semibold">{title}</h2><button type="button" className="planner-secondary" disabled={busy} onClick={close}>Close</button></header><div className="booking-review-body"><fieldset disabled={busy} className="min-w-0 space-y-4">{children}</fieldset></div><footer className="booking-review-footer"><button type="button" disabled={busy} onClick={close} className="planner-secondary">Cancel</button><button type="submit" disabled={busy} className="planner-primary">{busy ? 'Saving...' : 'Save'}</button></footer></form></BookingReviewDialog>;
}
export function BookingEntryForm({ trip, value, hotel, onChange, onHotelChange, onSave, onClose, busy, editing, warning }: { trip?: { dates: string }; value: BookingForm; hotel: AccommodationDraft; onChange: (value: BookingForm) => void; onHotelChange: (value: AccommodationDraft) => void; onSave: () => void; onClose: () => void; busy: boolean; editing: boolean; warning?: string }) {
  const [baseline] = useState(() => JSON.stringify({ value, hotel }));
  const field = (key: keyof BookingForm, label: string, type = 'text', required = false) => <label className="block" key={key}>{label}<input type={type} step={type === 'number' ? '0.01' : undefined} min={type === 'number' ? '0' : undefined} required={required} value={value[key]} onChange={event => onChange({ ...value, [key]: event.target.value })} className="planner-input mt-1" /></label>;
  const dateWarning = tripDateWarning(trip, value.booking_type === 'hotel' ? [hotel.checkInDate, hotel.checkOutDate] : [value.start_at.slice(0, 10), value.end_at.slice(0, 10)]);
  const hotelForm = value.booking_type === 'hotel', flight = value.booking_type === 'flight';
  return <EntryDialog title={`${editing ? 'Edit' : 'Add'} ${hotelForm ? 'accommodation' : flight ? 'flight' : 'ground transport'}`} dirty={baseline !== JSON.stringify({ value, hotel })} busy={busy} onClose={onClose} onSave={onSave}>
    {dateWarning && <p role="status" className="planner-notice text-sm">{dateWarning}</p>}
    {warning && <p className="planner-notice text-sm">{warning}</p>}
    {hotelForm ? <AccommodationFields compact value={hotel} onChange={onHotelChange} /> : <>
      {!flight && <label className="block">Transport type<select value={value.booking_type} onChange={event => onChange({ ...value, booking_type: event.target.value })} className="planner-input mt-1">{['train', 'bus', 'car_rental', 'transfer', 'ferry', 'other'].map(type => <option key={type} value={type}>{type.replaceAll('_', ' ')}</option>)}</select></label>}
      {field('title', flight ? 'Flight or route' : 'Booking title', 'text', true)}
      <div className="review-endpoints">{field('departure_location', flight ? 'Departure airport (IATA)' : 'From (optional)')}{field('arrival_location', flight ? 'Arrival airport (IATA)' : 'To (optional)')}{field('start_at', flight ? 'Departure · airport local (optional)' : 'Start (optional)', 'datetime-local')}{field('end_at', flight ? 'Arrival · airport local (optional)' : 'End (optional)', 'datetime-local')}</div>
      {flight && <p className="text-xs text-gray-500">Enter airport-local times. Add three-letter airport codes when adding a time; unknown timezones are never guessed.</p>}
    </>}
    <details className="space-y-3"><summary className="cursor-pointer py-2 font-medium">{hotelForm ? 'Booking status' : 'Additional details'}</summary><div className="space-y-3">
      {!hotelForm && <>{field('provider', 'Provider (optional)')}{field('confirmation_number', 'Confirmation number (optional)')}{field('location', 'Address or location (optional)')}<div className="review-endpoints">{field('price', 'Total price (optional)', 'number')}{field('currency', 'Currency (optional)')}</div>{field('source_url', 'Confirmation link (optional)', 'url')}<label className="block">Notes<textarea className="planner-input mt-1" value={value.notes} onChange={event => onChange({ ...value, notes: event.target.value })} /></label></>}
      <label className="block">Status<select className="planner-input mt-1" value={value.status} onChange={event => onChange({ ...value, status: event.target.value })}>{['planned', 'confirmed', 'cancelled', 'completed'].map(status => <option key={status} value={status}>{status[0].toUpperCase() + status.slice(1)}</option>)}</select></label>
    </div></details>
  </EntryDialog>;
}
export function EventEntryForm({ trip, value, onChange, busy, editing, onClose, onSave }: { trip?: { dates: string }; value: EventForm; onChange: (value: EventForm) => void; busy: boolean; editing: boolean; onClose: () => void; onSave: () => void }) {
  const [baseline] = useState(() => JSON.stringify(value));
  const field = (key: keyof EventForm, label: string, type = 'text', required = false) => <label className="block" key={key}>{label}<input className="planner-input mt-1" value={value[key]} type={type} required={required} onChange={event => onChange({ ...value, [key]: event.target.value })} /></label>;
  const dateWarning = tripDateWarning(trip, [value.event_date]);
  return <EntryDialog title={editing ? 'Edit activity' : 'Add activity or event'} dirty={baseline !== JSON.stringify(value)} busy={busy} onClose={onClose} onSave={onSave}>{dateWarning && <p role="status" className="planner-notice text-sm">{dateWarning}</p>}{field('title', 'Activity or event', 'text', true)}<div className="review-endpoints">{field('event_date', 'Date (optional)', 'date')}{field('start_time', 'Start time (optional)', 'time')}</div><details><summary className="cursor-pointer py-2 font-medium">Additional details</summary><div className="space-y-3 mt-3">{field('end_time', 'End time (optional)', 'time')}{field('location', 'Location (optional)')}{field('url', 'Link (optional)', 'url')}<label className="block">Notes<textarea className="planner-input mt-1" value={value.notes} onChange={event => onChange({ ...value, notes: event.target.value })} /></label></div></details></EntryDialog>;
}
export function NoteEntryForm({ onClose, onSave, busy }: { onClose: () => void; onSave: (note: string) => void; busy: boolean }) {
  const [note, setNote] = useState('');
  return <EntryDialog title="Add a note" dirty={!!note.trim()} busy={busy} onClose={onClose} onSave={() => onSave(note)}><label className="block">What would you like to remember?<textarea required rows={6} value={note} onChange={event => setNote(event.target.value)} className="planner-input mt-1" /></label></EntryDialog>;
}

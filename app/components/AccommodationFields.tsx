"use client";
import { accommodationNights, type AccommodationDraft } from '../../lib/accommodation';
const fields: { key: keyof AccommodationDraft; label: string; type?: string; required?: boolean }[] = [
  { key: 'propertyName', label: 'Property name', required: true }, { key: 'provider', label: 'Booking provider (optional)' },
  { key: 'city', label: 'City (optional)' }, { key: 'address', label: 'Address (optional)' },
  { key: 'checkInDate', label: 'Check-in date', type: 'date', required: true }, { key: 'checkOutDate', label: 'Check-out date', type: 'date', required: true },
  { key: 'checkInTime', label: 'Check-in time (optional, hotel local)', type: 'time' }, { key: 'checkOutTime', label: 'Check-out time (optional, hotel local)', type: 'time' },
  { key: 'totalPrice', label: 'Total booking price (optional)' }, { key: 'currency', label: 'Currency (e.g. EUR, optional)' },
  { key: 'confirmationNumber', label: 'Confirmation number (optional)' }, { key: 'freeCancellationDeadline', label: 'Free cancellation deadline (optional, YYYY-MM-DD or YYYY-MM-DDTHH:mm)' },
];
export default function AccommodationFields({ value, onChange, compact = false }: { value: AccommodationDraft; onChange: (value: AccommodationDraft) => void; compact?: boolean }) {
  const grid = (items: typeof fields) => <div className="review-endpoints">{items.map(field => <label key={field.key} className="block min-w-0">{field.label}<input required={field.required} type={field.type ?? 'text'} value={value[field.key]} maxLength={300} inputMode={field.key === 'totalPrice' ? 'decimal' : undefined} onChange={event => onChange({ ...value, [field.key]: event.target.value })} className="mt-1 w-full min-w-0 rounded border p-2" /></label>)}</div>;
  const optional = <div className="space-y-4">{compact && grid(fields.filter(field => !field.required))}<label className="block">Free cancellation conditions (optional)<textarea value={value.cancellationTerms} maxLength={2000} onChange={event => onChange({ ...value, cancellationTerms: event.target.value })} className="mt-1 w-full rounded border p-2" /></label><label className="block">Notes (optional)<textarea value={value.notes} maxLength={2000} onChange={event => onChange({ ...value, notes: event.target.value })} className="mt-1 w-full rounded border p-2" /></label></div>;
  return <div className="space-y-4 min-w-0">
    {grid(compact ? fields.filter(field => field.required) : fields)}
    <p>{Math.max(0, accommodationNights(value.checkInDate, value.checkOutDate))} nights. Dates stay as written; no check-in or check-out time is assumed.</p>
    {compact ? <details><summary className="cursor-pointer py-2 font-medium">Additional details</summary>{optional}</details> : optional}
  </div>;
}

"use client";
import type { ItineraryBookingDraft } from '../../lib/itinerary-booking';

export default function ItineraryBookingFields({ value, onChange }: { value: ItineraryBookingDraft; onChange: (value: ItineraryBookingDraft) => void }) {
  const activity = value.kind === 'activity';
  const field = (key: keyof ItineraryBookingDraft, label: string, type = 'text', required = false) => <label key={key} className="block">{label}<input required={required} type={type} value={value[key]} maxLength={key === 'departure' || key === 'arrival' || key === 'reference' ? 80 : key === 'address' ? 500 : 150} onChange={event => onChange({ ...value, [key]: event.target.value })} className="planner-input mt-1" /></label>;
  return <div className="space-y-4">
    {activity ? field('name', 'Event name', 'text', true) : <><label className="block">Transport type<select value={value.transportType} onChange={event => onChange({ ...value, transportType: event.target.value })} className="planner-input mt-1">{['train', 'bus', 'transfer', 'ferry', 'car_rental', 'other'].map(type => <option key={type} value={type}>{type.replaceAll('_', ' ')}</option>)}</select></label><div className="review-endpoints">{field('departure', 'Departure location', 'text', true)}{field('arrival', 'Arrival location', 'text', true)}</div></>}
    {field('date', activity ? 'Event date' : 'Departure date', 'date', true)}
    <details><summary className="cursor-pointer py-2 font-medium">Additional details</summary><div className="mt-3 space-y-3"><div className="review-endpoints">{field('startTime', activity ? 'Start time (optional)' : 'Departure time (optional)', 'time')}{!activity && field('arrivalDate', 'Arrival date (optional)', 'date')}{field('endTime', activity ? 'End time (optional)' : 'Arrival time (optional)', 'time')}</div>
      {activity ? <>{field('venue', 'Venue (optional)')}{field('address', 'Address (optional)')}</> : <>{field('operator', 'Operator (optional)')}{field('serviceNumber', 'Service number (optional)')}</>}
      <div className="review-endpoints">{field('price', 'Total price (optional)')}{field('currency', 'Currency (optional)')}</div>{field('reference', 'Confirmation reference (optional)')}{field('seat', activity ? 'Seat or sector (optional)' : 'Seat (optional)')}
      <label className="block">Notes<textarea maxLength={2000} value={value.notes} onChange={event => onChange({ ...value, notes: event.target.value })} className="planner-input mt-1" /></label>
    </div></details>
  </div>;
}

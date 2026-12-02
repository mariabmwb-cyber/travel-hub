"use client";
import { useState, type ReactNode } from 'react';
import { chronologicalTrips, tripCountdown, statusLabel, tripCalendarRange, tripDateLabel, tripStatus, visibleBookingNotes, type PlannerTrip } from '../../lib/trip-presentation';
import CountryFlag from './CountryFlag';
export default function TripDashboard({ trips, settings, onOpen, onAdd }: { trips: PlannerTrip[]; settings: ReactNode; onOpen: (id: string) => void; onAdd: () => void }) {
  const [filter, setFilter] = useState('Upcoming'), [search, setSearch] = useState('');
  const ordered = chronologicalTrips(trips);
  const nearest = ordered.find(trip => tripStatus(trip) === 'upcoming' && tripCalendarRange(trip));
  const visible = ordered.filter(trip => `${trip.destination} ${trip.country}`.toLowerCase().includes(search.toLowerCase()) && (filter === 'All trips' || filter === 'Upcoming' ? filter === 'All trips' || tripStatus(trip) !== 'past' : tripStatus(trip) === 'past'));
  return <main className="planner-shell">
    <header className="planner-topbar"><span className="planner-brand">↗ travel hub</span><div className="flex items-center gap-2">{settings}<button type="button" onClick={onAdd} className="planner-primary">Add trip</button></div></header>
    <div className="planner-content">
      <div className="planner-page-heading"><div><p className="planner-eyebrow">YOUR TRAVEL SPACE</p><h1>Your journeys</h1><p className="planner-muted">A little planning. More looking forward.</p></div><label className="block text-sm">Find a trip<input aria-label="Search trips" value={search} onChange={event => setSearch(event.target.value)} placeholder="Destination or country" className="planner-input mt-1" /></label></div>
      <nav className="planner-filters" aria-label="Filter trips">{['Upcoming', 'Past', 'All trips'].map(value => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)} className={filter === value ? 'planner-filter active' : 'planner-filter'}>{value}</button>)}</nav>
      <div className="planner-trip-grid">{visible.map(trip => <button key={trip.id} type="button" onClick={() => onOpen(trip.id)} className={`planner-trip-card ${nearest?.id === trip.id ? 'next-trip' : ''}`}>
        <div className="planner-trip-cover"><CountryFlag country={trip.country} className="h-12 w-[72px] rounded-sm shadow-sm" /><span className="planner-status">{statusLabel(tripStatus(trip))}</span></div>
        <div className="p-5"><p className="planner-eyebrow">{nearest?.id === trip.id ? 'NEXT UP' : trip.country}</p><h2 className="mt-1 text-2xl font-semibold">{trip.destination}</h2><p className="mt-2 text-sm text-gray-600">{tripDateLabel(trip)}</p>{nearest?.id === trip.id && tripCountdown(trip) && <p className="mt-2 text-sm font-medium text-[#315b43]">{tripCountdown(trip)}</p>}{visibleBookingNotes(trip.details) && <p className="mt-3 line-clamp-2 text-sm text-gray-500">{visibleBookingNotes(trip.details)}</p>}<p className="mt-5 text-sm font-medium text-[#24483e]">View trip <span aria-hidden="true">↗</span></p></div>
      </button>)}</div>
      {!visible.length && <div className="planner-empty"><h2 className="font-semibold">{search ? 'No matching trips' : 'Your next trip starts here'}</h2><p className="mt-2 planner-muted">{search ? 'Try another destination or show all trips.' : 'Add a destination, then keep your plans and bookings together.'}</p><button type="button" onClick={onAdd} className="planner-primary mt-4">Add trip</button></div>}
    </div>
  </main>;
}

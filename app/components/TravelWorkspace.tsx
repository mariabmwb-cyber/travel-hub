
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { flightDisplayParts } from '../../lib/flight-times';
import { supabase } from "../../lib/supabase";
import TravelSettings from "./TravelSettings";
import GmailTripSearch from "./GmailTripSearch";

import AccommodationEditor from './AccommodationEditor';
import { emptyAccommodation, validateAccommodation, accommodationDraftFromRow, type AccommodationDetails } from '../../lib/accommodation';

import { readItineraryBooking } from '../../lib/itinerary-booking';
import ItineraryBookingReview from './ItineraryBookingReview';
import TripDashboard from './TripDashboard';
import TripPageView, { type AddToTripKind } from './TripPageView';
import { BookingEntryForm, EventEntryForm, NoteEntryForm } from './TripEntryForms';
import { mergeBookingNotes, visibleBookingNotes, flightTimeWarnings, editedFlightTime } from '../../lib/trip-presentation';

type Trip = {
  start_date?: string | null; end_date?: string | null;
  id: string;
  destination: string;
  country: string;
  dates: string;
  status: "upcoming" | "past";
  emoji: string;
  color: string;
  details: string;
  transport_not_needed: boolean;
  accommodation_not_needed: boolean;
};

type Booking = {
  accommodation_details?: AccommodationDetails | null;
  id: string;
  trip_id: string;
  booking_type:
    | "flight"
    | "hotel"
    | "train"
    | "bus"
    | "car_rental"
    | "transfer"
    | "ferry"
    | "other";
  title: string;
  provider: string | null;
  confirmation_number: string | null;
  status: "planned" | "confirmed" | "cancelled" | "completed";
  start_at: string | null;
  end_at: string | null;
  location: string | null;
  departure_location: string | null;
  arrival_location: string | null;
  price: number | null;
  currency: string | null;
  notes: string | null;
  source_url: string | null;
  source_type: "manual" | "gmail";
  source_item_id: string | null;
  transport_segment_id: string | null;
  stay_id: string | null;
};

type TripEvent = {
  id: string;
  trip_id: string;
  title: string;
  event_date: string | null;
  start_time: string | null;
  end_time: string | null;
  location: string | null;
  notes: string | null;
  url: string | null;
  source_type: "manual" | "google_calendar";
};

type TimelineItem = {
  id: string;
  kind: "event" | "booking";
  title: string;
  date: string | null;
  checkoutDate?: string | null;
  startTime: string | null;
  endTime: string | null;
  location: string | null;
  notes: string | null;
  url: string | null;
  bookingType?: Booking["booking_type"];
  status?: Booking["status"];
  provider?: string | null;
  confirmationNumber?: string | null;
  departureLocation?: string | null;
  arrivalLocation?: string | null;
  price?: number | null;
  currency?: string | null;
};

export default function TravelWorkspace({ initialTripId }: { initialTripId?: string } = {}) {
  const router = useRouter();
  const [trips, setTrips] = useState<Trip[]>([]);
  const [gmailTripId, setGmailTripId] = useState<string | null>(null);
  const [itineraryEditing, setItineraryEditing] = useState<Booking | null>(null);
  const [accommodationEditing, setAccommodationEditing] = useState<Booking | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [bookingRefresh, setBookingRefresh] = useState(0);
  const [isLoadingBookings, setIsLoadingBookings] = useState(false);
  const [tripEvents, setTripEvents] = useState<TripEvent[]>([]);
  const [isLoadingEvents, setIsLoadingEvents] = useState(false);
  const [isAddingEvent, setIsAddingEvent] = useState(false);
  const [isSavingEvent, setIsSavingEvent] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [eventForm, setEventForm] = useState({
    title: "",
    event_date: "",
    start_time: "",
    end_time: "",
    location: "",
    notes: "",
    url: "",
  });
  const [isAddingBooking, setIsAddingBooking] = useState(false);
  const [editingBookingId, setEditingBookingId] = useState<string | null>(null);
  const [isSavingBooking, setIsSavingBooking] = useState(false);

  const [hotelDraft, setHotelDraft] = useState(emptyAccommodation);
  const [bookingForm, setBookingForm] = useState({
    booking_type: "flight" as Booking["booking_type"],
    title: "",
    provider: "",
    confirmation_number: "",
    status: "confirmed" as Booking["status"],
    start_at: "",
    end_at: "",
    location: "",
    departure_location: "",
    arrival_location: "",
    price: "",
    currency: "EUR",
    notes: "",
    source_url: "",
  });
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteBusy, setNoteBusy] = useState(false);
  const [isLoadingTrips, setIsLoadingTrips] = useState(true);

  const [selectedTrip, setSelectedTrip] = useState<Trip | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [form, setForm] = useState({
  destination: "",
  country: "",
  dates: "",
  details: "",
  });

  useEffect(() => {
  let active = true;
  async function loadTrips() {
    const { data: sessionData, error: sessionError } =
      await supabase.auth.getSession();

    if (sessionError || !sessionData.session) {
      router.push("/login");
      return;
    }

    const userId = sessionData.session.user.id;

    const { data, error } = await supabase
      .from("trips")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (!active) return;
    if (error) {
      console.error("Could not load trips:", error.message);
      alert("Could not load trips. Please check the connection and try again.");
      setIsLoadingTrips(false);
      return;
    }

    const loadedTrips: Trip[] = (data ?? []).map((trip) => ({
      id: trip.id,
      destination: trip.destination,
      country: trip.country,
      start_date: trip.start_date, end_date: trip.end_date,
      dates:
        trip.date_label ||
        (trip.start_date && trip.end_date
           ? `${trip.start_date} – ${trip.end_date}`
           : "Dates to be confirmed"),
      status: trip.status,
      emoji: trip.emoji || "✈️",
      color: trip.color || "from-sky-100 to-blue-50",
      details: trip.details || "",
      transport_not_needed: trip.transport_not_needed,
      accommodation_not_needed: trip.accommodation_not_needed,
    }));

    setTrips(loadedTrips);
    if (initialTripId) setSelectedTrip(loadedTrips.find(trip => trip.id === initialTripId) ?? null);
    setIsLoadingTrips(false);
  }

  loadTrips();
  return () => { active = false; };
}, [router, initialTripId]);

const selectedTripId = selectedTrip?.id;
useEffect(() => {
  let active = true;
  async function loadBookings() {
    if (!selectedTripId) {
      setBookings([]); setIsLoadingBookings(false);
      return;
    }

    setIsLoadingBookings(true);

    const { data, error } = await supabase
      .from("bookings")
      .select("*")
      .eq("trip_id", selectedTripId)
      .order("start_at", { ascending: true });

    if (!active) return;
    if (error) {
      console.error("Could not load bookings:", error.message);
      setBookings([]);
    } else {
      setBookings((data ?? []) as Booking[]);
    }

    setIsLoadingBookings(false);
  }

  loadBookings();
  return () => { active = false; };
}, [selectedTripId, bookingRefresh]);


useEffect(() => {
  let active = true;
  async function loadTripEvents() {
    if (!selectedTripId) {
      setTripEvents([]); setIsLoadingEvents(false);
      return;
    }

    setIsLoadingEvents(true);

    const { data, error } = await supabase
      .from("trip_events")
      .select("*")
      .eq("trip_id", selectedTripId)
      .order("event_date", { ascending: true })
      .order("start_time", { ascending: true });

    if (!active) return;
    if (error) {
      console.error("Could not load trip events:", error.message);
      setTripEvents([]);
    } else {
      setTripEvents((data ?? []) as TripEvent[]);
    }

    setIsLoadingEvents(false);
  }

  loadTripEvents();
  return () => { active = false; };
}, [selectedTripId]);

if (isLoadingTrips) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f7f7f2]">
      <p className="text-[#24483e]">Loading your trips...</p>
    </main>
  );
}

function addTrip() {
  setEditingId(null);
  setForm({
    destination: "",
    country: "",
    dates: "",
    details: "",
  });
  setSelectedTrip(null);
  setIsEditing(true);
}

function startEdit(trip: Trip) {
  setEditingId(trip.id);
  setForm({
    destination: trip.destination,
    country: trip.country,
    dates: trip.dates,
    details: trip.details,
  });
  setIsEditing(true);
}


async function saveTrip() {
  const destination = form.destination.trim();
  const country = form.country.trim();

  if (!destination || !country) {
    alert("Please enter a destination and country.");
    return;
  }

  const { data: sessionData, error: sessionError } =
    await supabase.auth.getSession();

  if (sessionError || !sessionData.session) {
    alert("Please sign in again.");
    router.push("/login");
    return;
  }

  const userId = sessionData.session.user.id;

  if (editingId !== null) {
    const { data, error } = await supabase
      .from("trips")
      .update({
        destination,
        country,
        date_label: form.dates,
        details: form.details,
        updated_at: new Date().toISOString(),
      })
      .eq("id", editingId)
      .eq("user_id", userId)
      .select()
      .single();

    if (error) {
      console.error("Could not update trip:", error.message);
      alert("Could not save changes: " + error.message);
      return;
    }

    setTrips((current) =>
      current.map((trip) =>
        trip.id === editingId
          ? {
              ...trip,
              destination: data.destination,
              country: data.country,
              dates: data.date_label || "Dates to be confirmed",
              details: data.details || "",
            }
          : trip
      )
    );
  } else {
    const { data, error } = await supabase
      .from("trips")
      .insert({
        user_id: userId,
        destination,
        country,
        date_label: form.dates,
        details: form.details,
        status: "upcoming",
        emoji: "✈️",
        color: "from-sky-100 to-blue-50",
      })
      .select()
      .single();

    if (error) {
      console.error("Could not create trip:", error.message);
      alert("Could not save trip: " + error.message);
      return;
    }

    const newTrip: Trip = {
      id: data.id,
      destination: data.destination,
      country: data.country,
      dates: data.date_label || "Dates to be confirmed",
      status: data.status,
      emoji: data.emoji || "✈️",
      color: data.color || "from-sky-100 to-blue-50",
      details: data.details || "",
      transport_not_needed: false,
      accommodation_not_needed: false,
    };

    setTrips((current) => [newTrip, ...current]);
  }

  if (selectedTrip?.id === editingId) setSelectedTrip(current => current ? { ...current, destination, country, dates: form.dates, details: form.details } : null);
  setIsEditing(false);
  setEditingId(null);
}

async function updateEssentialStatus(
  field: "transport_not_needed" | "accommodation_not_needed",
  value: boolean
) {
  if (!selectedTrip) return;

  const { data: sessionData, error: sessionError } =
    await supabase.auth.getSession();

  if (sessionError || !sessionData.session) {
    alert("Please sign in again.");
    router.push("/login");
    return;
  }

  const { error } = await supabase
    .from("trips")
    .update({
      [field]: value,
      updated_at: new Date().toISOString(),
    })
    .eq("id", selectedTrip.id)
    .eq("user_id", sessionData.session.user.id);

  if (error) {
    console.error("Could not update trip essentials:", error.message);
    alert("Could not update status: " + error.message);
    return;
  }

  const updatedTrip = {
    ...selectedTrip,
    [field]: value,
  };

  setTrips((current) =>
    current.map((trip) =>
      trip.id === selectedTrip.id ? updatedTrip : trip
    )
  );

  setSelectedTrip(updatedTrip);
}

async function deleteTrip(trip: Trip) {
  const confirmed = window.confirm(
    `Delete the trip to ${trip.destination}?`
  );

  if (!confirmed) return;

  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id;

  if (!userId) {
    alert("Please sign in again.");
    router.push("/login");
    return;
  }

  const { error } = await supabase
    .from("trips")
    .delete()
    .eq("id", trip.id)
    .eq("user_id", userId);

  if (error) {
    console.error("Could not delete trip:", error.message);
    alert("Could not delete trip: " + error.message);
    return;
  }

  setTrips((current) =>
    current.filter((item) => item.id !== trip.id)
  );

  setSelectedTrip(null); router.push('/');
}

function toLocalDateTimeInput(value: string): string {
  const date = new Date(value);

  const pad = (number: number) => String(number).padStart(2, "0");

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}


function startEditBooking(booking: Booking) {
  if (readItineraryBooking(booking.notes)) { setItineraryEditing(booking); return; }
  if (booking.booking_type === 'hotel') { setAccommodationEditing(booking); return; }
  const airportFlight = booking.booking_type === 'flight';
  const departure = airportFlight ? flightDisplayParts(booking.start_at, booking.departure_location) : null;
  const arrival = airportFlight ? flightDisplayParts(booking.end_at, booking.arrival_location) : null;
  setBookingForm({
    booking_type: booking.booking_type,
    title: booking.title,
    provider: booking.provider ?? "",
    confirmation_number: booking.confirmation_number ?? "",
    status: booking.status,
    start_at: booking.start_at
  ? departure ? `${departure.date}T${departure.time}` : airportFlight ? "" : toLocalDateTimeInput(booking.start_at)
  : "",
end_at: booking.end_at
  ? arrival ? `${arrival.date}T${arrival.time}` : airportFlight ? "" : toLocalDateTimeInput(booking.end_at)
  : "",
    location: booking.location ?? "",
    departure_location: booking.departure_location ?? "",
    arrival_location: booking.arrival_location ?? "",
    price: booking.price != null ? String(booking.price) : "",
    currency: booking.currency ?? "EUR",
    notes: visibleBookingNotes(booking.notes),
    source_url: booking.source_url ?? "",
  });

  setEditingBookingId(booking.id);
  setIsAddingBooking(true);
}

function resetBookingForm() {
  setHotelDraft(emptyAccommodation());
  setBookingForm({
    booking_type: "flight",
    title: "",
    provider: "",
    confirmation_number: "",
    status: "confirmed",
    start_at: "",
    end_at: "",
    location: "",
    departure_location: "",
    arrival_location: "",
    price: "",
    currency: "EUR",
    notes: "",
    source_url: "",
  });

  setEditingBookingId(null);
}

async function saveTripEvent() {
  if (!selectedTrip) return;

  const title = eventForm.title.trim();

  if (!title) {
    alert("Please enter an event title.");
    return;
  }

  setIsSavingEvent(true);

  try {
    const { data: sessionData, error: sessionError } =
      await supabase.auth.getSession();

    if (sessionError || !sessionData.session) {
      alert("Please sign in again.");
      router.push("/login");
      return;
    }

    const userId = sessionData.session.user.id;

    const eventData = {
  trip_id: selectedTrip.id,
  user_id: userId,
  title,
  event_date: eventForm.event_date || null,
  start_time: eventForm.start_time || null,
  end_time: eventForm.end_time || null,
  location: eventForm.location.trim() || null,
  notes: mergeBookingNotes(tripEvents.find(event => event.id === editingEventId)?.notes, eventForm.notes),
  url: eventForm.url.trim() || null,
};


const query = editingEventId
  ? supabase
      .from("trip_events")
      .update(eventData)
      .eq("id", editingEventId)
      .eq("user_id", userId)
      .eq("trip_id", selectedTrip.id)
  : supabase
      .from("trip_events")
      .insert({
        ...eventData,
        source_type: "manual",
      });

const { data, error } = await query.select().single();

    if (error) {
      console.error("Could not save event:", error.message);
      alert("Could not save event: " + error.message);
      return;
    }

    setTripEvents((current) => {
  const updatedEvents = editingEventId
    ? current.map((item) =>
        item.id === editingEventId ? (data as TripEvent) : item
      )
    : [...current, data as TripEvent];

  return updatedEvents.sort((a, b) => {
    const dateA = a.event_date ?? "9999-12-31";
    const dateB = b.event_date ?? "9999-12-31";

    if (dateA !== dateB) return dateA.localeCompare(dateB);

    return (a.start_time ?? "99:99").localeCompare(
      b.start_time ?? "99:99"
    );
  });
});

    setEventForm({
      title: "",
      event_date: "",
      start_time: "",
      end_time: "",
      location: "",
      notes: "",
      url: "",
    });

    setIsAddingEvent(false);
    setEditingEventId(null);
  } finally {
    setIsSavingEvent(false);
  }
}

function startEditEvent(event: TimelineItem) {
  setEditingEventId(event.id);

  setEventForm({
    title: event.title,
    event_date: event.date ?? "",
    start_time: event.startTime ?? "",
    end_time: event.endTime ?? "",
    location: event.location ?? "",
    notes: visibleBookingNotes(event.notes),
    url: event.url ?? "",
  });

  setIsAddingEvent(true);
}

async function deleteTripEvent(eventId: string) {
  const confirmed = window.confirm(
    "Are you sure you want to delete this event?"
  );

  if (!confirmed) return;

  const { data: { session } } = await supabase.auth.getSession();
  if (!session) { router.push('/login'); return; }
  const { error } = await supabase
    .from("trip_events")
    .delete()
    .eq("id", eventId).eq("user_id", session.user.id);

  if (error) {
    console.error("Could not delete event:", error.message);
    alert("Could not delete event: " + error.message);
    return;
  }

  setTripEvents((current) =>
    current.filter((event) => event.id !== eventId)
  );
}

 async function saveBooking() {
  if (!selectedTrip) return;

  const title = bookingForm.booking_type === 'hotel' ? hotelDraft.propertyName.trim() : bookingForm.title.trim();
  if (bookingForm.booking_type === 'hotel') { const issues = validateAccommodation(hotelDraft).errors; if (issues.length) { alert(issues.join(' ')); return; } }

  if (!title) {
    alert("Please enter a booking title.");
    return;
  }

  if (
    bookingForm.price.trim() &&
    (!Number.isFinite(Number(bookingForm.price)) ||
      Number(bookingForm.price) < 0)
  ) {
    alert("Please enter a valid price.");
    return;
  }

  const airportFlightEdit = bookingForm.booking_type === 'flight';
  const originalBooking = bookings.find(booking => booking.id === editingBookingId);
  const departure = airportFlightEdit ? editedFlightTime(originalBooking, bookingForm.start_at, bookingForm.departure_location, 'departure') : null;
  const arrival = airportFlightEdit ? editedFlightTime(originalBooking, bookingForm.end_at, bookingForm.arrival_location, 'arrival') : null;
  const unchangedDeparture = departure?.unchanged;
  const unchangedArrival = arrival?.unchanged;
  if (airportFlightEdit && ((bookingForm.start_at && !departure?.utc && !unchangedDeparture) || (bookingForm.end_at && !arrival?.utc && !unchangedArrival))) {
    alert(`Cannot resolve airport local time: ${[bookingForm.start_at && departure?.reason, bookingForm.end_at && arrival?.reason].filter(Boolean).join('; ')}`);
    return;
  }
  if (
    bookingForm.start_at &&
    bookingForm.end_at &&
    (airportFlightEdit ? (unchangedArrival ? originalBooking!.end_at! : arrival!.utc!) < (unchangedDeparture ? originalBooking!.start_at! : departure!.utc!) : bookingForm.end_at < bookingForm.start_at)
  ) {
    alert("End date must be after start date.");
    return;
  }

  setIsSavingBooking(true);

  try {
    const { data: sessionData, error: sessionError } =
      await supabase.auth.getSession();

    if (sessionError || !sessionData.session) {
      alert("Please sign in again.");
      router.push("/login");
      return;
    }

    const userId = sessionData.session.user.id;

    if (bookingForm.booking_type === 'hotel') {
      const response = await fetch('/api/bookings/accommodation', { method: 'POST', headers: { Authorization: 'Bearer ' + sessionData.session.access_token, 'Content-Type': 'application/json' }, body: JSON.stringify({ tripId: selectedTrip.id, accommodation: hotelDraft, status: bookingForm.status }) });
      const result = await response.json();
      if (!response.ok) { alert(result.error || 'Unable to save accommodation.'); return; }
      setBookings(current => [...current, result.booking as Booking]); resetBookingForm(); setIsAddingBooking(false); return;
    }

    const bookingData = {
      booking_type: bookingForm.booking_type,
      title,
      provider: bookingForm.provider.trim() || null,
      confirmation_number:
        bookingForm.confirmation_number.trim() || null,
      status: bookingForm.status,
      start_at: airportFlightEdit ? unchangedDeparture ? originalBooking!.start_at : departure?.utc ?? null : bookingForm.start_at
        ? new Date(bookingForm.start_at).toISOString()
        : null,
      end_at: airportFlightEdit ? unchangedArrival ? originalBooking!.end_at : arrival?.utc ?? null : bookingForm.end_at
        ? new Date(bookingForm.end_at).toISOString()
        : null,
      location: bookingForm.location.trim() || null,
      departure_location:
        bookingForm.departure_location.trim() || null,
      arrival_location: bookingForm.arrival_location.trim() || null,
      price: bookingForm.price.trim()
        ? Number(bookingForm.price)
        : null,
      currency: bookingForm.currency.trim() || "EUR",
      notes: [mergeBookingNotes(originalBooking?.notes, bookingForm.notes), airportFlightEdit && !originalBooking && (departure?.utc || arrival?.utc) ? 'Airport-local time entered in Travel Hub.' : ''].filter(Boolean).join('\n') || null,
      source_url: originalBooking?.source_type === 'gmail' ? originalBooking.source_url : bookingForm.source_url.trim() || null,
    };

    if (editingBookingId !== null) {
      const { data, error } = await supabase
        .from("bookings")
        .update({
          ...bookingData,
          updated_at: new Date().toISOString(),
        })
        .eq("id", editingBookingId)
        .eq("trip_id", selectedTrip.id)
        .eq("user_id", userId)
        .select()
        .single();

      if (error) {
        console.error("Could not update booking:", error.message);
        alert("Could not update booking: " + error.message);
        return;
      }

      setBookings((current) =>
        current.map((booking) =>
          booking.id === editingBookingId ? (data as Booking) : booking
        ).sort((a, b) => {
          if (!a.start_at) return 1;
          if (!b.start_at) return -1;
          return a.start_at.localeCompare(b.start_at);
        })
      );
    } else {
      const { data, error } = await supabase
        .from("bookings")
        .insert({
          ...bookingData,
          trip_id: selectedTrip.id,
          user_id: userId,
          source_type: "manual",
        })
        .select()
        .single();

      if (error) {
        console.error("Could not save booking:", error.message);
        alert("Could not save booking: " + error.message);
        return;
      }

      setBookings((current) =>
        [...current, data as Booking].sort((a, b) => {
          if (!a.start_at) return 1;
          if (!b.start_at) return -1;
          return a.start_at.localeCompare(b.start_at);
        })
      );
    }

    setBookingForm({
      booking_type: "flight",
      title: "",
      provider: "",
      confirmation_number: "",
      status: "confirmed",
      start_at: "",
      end_at: "",
      location: "",
      departure_location: "",
      arrival_location: "",
      price: "",
      currency: "EUR",
      notes: "",
      source_url: "",
    });

    setEditingBookingId(null);
    setIsAddingBooking(false);
  } catch {
    alert('Unable to save booking. Please check your connection and try again.');
  } finally {
    setIsSavingBooking(false);
  }
}

async function deleteBooking(booking: Booking) {
  const confirmed = window.confirm(
    `Delete booking "${booking.title}"?`
  );

  if (!confirmed) return;

  const { data: sessionData, error: sessionError } =
    await supabase.auth.getSession();

  if (sessionError || !sessionData.session) {
    alert("Please sign in again.");
    router.push("/login");
    return;
  }

  const userId = sessionData.session.user.id;

  const { error } = await supabase
    .from("bookings")
    .delete()
    .eq("id", booking.id)
    .eq("user_id", userId);

  if (error) {
    console.error("Could not delete booking:", error.message);
    alert("Could not delete booking: " + error.message);
    return;
  }

  setBookings((current) =>
    current.filter((item) => item.id !== booking.id)
  );
}


function openTrip(id: string) { const trip = trips.find(value => value.id === id); if (!trip) return; setSelectedTrip(trip); router.push('/trips/' + encodeURIComponent(id)); }
function goBack() { setSelectedTrip(null); setGmailTripId(null); router.push('/'); }
function addToTrip(kind: AddToTripKind) {
  setGmailTripId(null); setIsAddingEvent(false); setIsAddingBooking(false); setNoteOpen(false); resetBookingForm();
  if (kind === 'gmail') { setGmailTripId(selectedTrip!.id); return; }
  if (kind === 'note') { setNoteOpen(true); return; }
  if (kind === 'event') { setEditingEventId(null); setEventForm({ title: '', event_date: '', start_time: '', end_time: '', location: '', notes: '', url: '' }); setIsAddingEvent(true); return; }
  setBookingForm(current => ({ ...current, booking_type: kind === 'ground' ? 'train' : kind })); setIsAddingBooking(true);
}
async function saveNote(note: string) {
  if (!selectedTrip || !note.trim() || noteBusy) return;
  setNoteBusy(true);
  try {
    const { data: { session } } = await supabase.auth.getSession(); if (!session) { alert('Please sign in again.'); return; }
    const details = [selectedTrip.details, note.trim()].filter(Boolean).join('\n\n');
    const { error } = await supabase.from('trips').update({ details, updated_at: new Date().toISOString() }).eq('id', selectedTrip.id).eq('user_id', session.user.id);
    if (error) { alert('Could not save the note.'); return; }
    const updated = { ...selectedTrip, details }; setSelectedTrip(updated); setTrips(current => current.map(trip => trip.id === updated.id ? updated : trip)); setNoteOpen(false);
  } finally { setNoteBusy(false); }
}
const settings = <TravelSettings trips={trips.map(trip => ({ id: trip.id, destination: trip.destination, dates: trip.dates }))} onImported={() => setBookingRefresh(current => current + 1)} />;
return <>
  {selectedTrip ? <TripPageView key={selectedTrip.id} trip={selectedTrip} bookings={bookings} events={tripEvents} settings={settings} loading={isLoadingBookings || isLoadingEvents} onBack={goBack} onNavigate={() => setGmailTripId(null)} onAdd={addToTrip}
    onEditBooking={id => { const booking = bookings.find(value => value.id === id); if (booking) startEditBooking(booking); }}
    onDeleteBooking={id => { const booking = bookings.find(value => value.id === id); if (booking) deleteBooking(booking); }}
    onEditEvent={id => { const event = tripEvents.find(value => value.id === id); if (event) startEditEvent({ ...event, kind: 'event', date: event.event_date, startTime: event.start_time, endTime: event.end_time }); }}
    onDeleteEvent={id => { const event = tripEvents.find(value => value.id === id); if (event) deleteTripEvent(id); }} onEditTrip={() => startEdit(selectedTrip)} onDeleteTrip={() => deleteTrip(selectedTrip)} onNeeded={updateEssentialStatus}
    panel={gmailTripId === selectedTrip.id ? <section className="mt-5 rounded-xl border border-gray-200 bg-white p-4"><div className="flex items-center justify-between"><h2 className="font-semibold">Add from Gmail</h2><button type="button" onClick={() => setGmailTripId(null)} className="planner-secondary">Close search</button></div><GmailTripSearch key={selectedTrip.id} trip={selectedTrip} trips={trips} onImported={() => setBookingRefresh(current => current + 1)} /></section> : null} />
    : initialTripId ? <main className="planner-shell"><div className="planner-content"><button type="button" onClick={goBack} className="planner-back">Back to my trips</button><h1 className="mt-6 text-2xl font-semibold">This trip is unavailable</h1><p className="planner-muted">It may have been removed or belong to another account.</p></div></main>
    : <TripDashboard trips={trips} settings={settings} onOpen={openTrip} onAdd={addTrip} />}
  {isAddingBooking && <BookingEntryForm key={editingBookingId ?? bookingForm.booking_type} trip={selectedTrip ?? undefined} value={bookingForm} hotel={hotelDraft} onChange={value => setBookingForm({ ...value, booking_type: value.booking_type as Booking['booking_type'], status: value.status as Booking['status'] })} onHotelChange={setHotelDraft} onSave={saveBooking} onClose={() => { resetBookingForm(); setIsAddingBooking(false); }} busy={isSavingBooking} editing={editingBookingId !== null} warning={editingBookingId ? flightTimeWarnings(bookings.find(booking => booking.id === editingBookingId)!).join(' ') : undefined} />}
  {isAddingEvent && <EventEntryForm key={editingEventId ?? 'new-event'} trip={selectedTrip ?? undefined} value={eventForm} onChange={setEventForm} busy={isSavingEvent} editing={editingEventId !== null} onClose={() => { setIsAddingEvent(false); setEditingEventId(null); }} onSave={saveTripEvent} />}
  {noteOpen && <NoteEntryForm onClose={() => setNoteOpen(false)} onSave={saveNote} busy={noteBusy} />}
  {itineraryEditing && <ItineraryBookingReview key={itineraryEditing.id} kind={readItineraryBooking(itineraryEditing.notes)!.kind} initial={{ ...readItineraryBooking(itineraryEditing.notes)!, notes: visibleBookingNotes(itineraryEditing.notes) }} sourceUrl={itineraryEditing.source_url} trips={trips} initialTripId={itineraryEditing.trip_id} onClose={() => setItineraryEditing(null)} editing={{ id: itineraryEditing.id, status: itineraryEditing.status, onSaved: row => setBookings(current => current.map(booking => booking.id === itineraryEditing.id ? row as Booking : booking)) }} />}
  {accommodationEditing && <AccommodationEditor key={accommodationEditing.id} id={accommodationEditing.id} status={accommodationEditing.status} legacy={!accommodationEditing.accommodation_details} initial={{ ...accommodationDraftFromRow(accommodationEditing), notes: visibleBookingNotes(accommodationEditing.notes) }} onClose={() => setAccommodationEditing(null)} onSaved={row => setBookings(current => current.map(booking => booking.id === accommodationEditing.id ? row as Booking : booking))} />}
      {isEditing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              saveTrip();
            }}
            className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl sm:p-8"
          >
            <div className="mb-6 flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-widest text-gray-400">
                  YOUR JOURNEY
                </p>
                <h2 className="mt-2 text-2xl font-semibold">
                  {editingId === null ? "Add a trip" : "Edit trip"}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="rounded-full bg-gray-100 px-3 py-1 text-gray-600 hover:bg-gray-200"
                aria-label="Close form"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4">
              <label className="block text-sm font-medium">
                Destination *
                <input
                  required
                  value={form.destination}
                  onChange={(event) =>
                    setForm({ ...form, destination: event.target.value })
                  }
                  placeholder="e.g. Rome"
                  className="mt-2 w-full rounded-xl border border-gray-200 px-4 py-3 font-normal outline-none focus:border-[#789487]"
                />
              </label>

              <label className="block text-sm font-medium">
                Country *
                <input
                  required
                  value={form.country}
                  onChange={(event) =>
                    setForm({ ...form, country: event.target.value })
                  }
                  placeholder="e.g. Italy"
                  className="mt-2 w-full rounded-xl border border-gray-200 px-4 py-3 font-normal outline-none focus:border-[#789487]"
                />
              </label>

              <label className="block text-sm font-medium">
                Dates
                <input
                  value={form.dates}
                  onChange={(event) =>
                    setForm({ ...form, dates: event.target.value })
                  }
                  placeholder="e.g. 10–14 December 2026"
                  className="mt-2 w-full rounded-xl border border-gray-200 px-4 py-3 font-normal outline-none focus:border-[#789487]"
                />
              </label>

              <label className="block text-sm font-medium">
                Plans and notes
                <textarea
                  value={form.details}
                  onChange={(event) =>
                    setForm({ ...form, details: event.target.value })
                  }
                  placeholder="Museums, restaurants, events..."
                  rows={3}
                  className="mt-2 w-full resize-y rounded-xl border border-gray-200 px-4 py-3 font-normal outline-none focus:border-[#789487]"
                />
              </label>
            </div>

            <div className="mt-7 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="rounded-xl px-4 py-3 text-sm font-medium text-gray-600 hover:bg-gray-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#24483e] px-5 py-3 text-sm font-medium text-white hover:bg-[#19372f]"
              >
                Save trip
              </button>
            </div>
          </form>
        </div>
      )}


</>;
}

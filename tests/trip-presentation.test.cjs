/* eslint-disable @typescript-eslint/no-require-imports -- Pure UI models compiled in memory. */
const ts = require('typescript'), fs = require('node:fs');
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText, filename);
const { test } = require('node:test'), assert = require('node:assert/strict');
const { tripCalendarRange, tripStatus, chronologicalTrips, tripDateLabel, calendarLabel, visibleBookingNotes, mergeBookingNotes, tripItinerary, flightLocalParts, flightTimeWarnings, editedFlightTime, destinationFlag } = require('../lib/trip-presentation.ts');
const { importManifest } = require('../lib/gmail-import-status.ts');
const { relatedBookingNotices } = require('../lib/gmail-search.ts');
const trip = (dates, id = 'synthetic') => ({ id, dates, destination: 'Example destination', country: 'Italy', status: 'upcoming', details: '', transport_not_needed: false, accommodation_not_needed: false });
const booking = (changes = {}) => ({ id: 'synthetic-flight', booking_type: 'flight', title: 'BCN to ATH', provider: 'Aegean Airlines', status: 'confirmed', confirmation_number: null, start_at: '2028-01-12T11:00:00Z', end_at: '2028-01-12T14:00:00Z', departure_location: 'BCN', arrival_location: 'ATH', location: null, price: null, currency: null, notes: 'Flight A3601. Airport local times: departure 2028-01-12T12:00, arrival 2028-01-12T16:00.', source_type: 'gmail', source_url: 'https://mail.google.com/mail/u/0/#all/abcdef', source_item_id: 'flight:A3601:2028-01-12:BCN:ATH:SYNTHETIC', ...changes });
test('trip dates and read-only status handle valid ranges, boundaries and tentative labels', () => {
  for (const label of ['12–19 January 2028', '12-19 Jan 2028', '2028-01-12 – 2028-01-19']) assert.deepEqual(tripCalendarRange(trip(label)), { start: '2028-01-12', end: '2028-01-19' });
  assert.deepEqual(tripCalendarRange(trip('29 Oct–1 Nov 2028')), { start: '2028-10-29', end: '2028-11-01' });
  assert.deepEqual(tripCalendarRange(trip('29 Dec 2028–2 Jan 2029')), { start: '2028-12-29', end: '2029-01-02' });
  const original = trip('12–19 Jan 2028'); const snapshot = JSON.stringify(original);
  assert.equal(tripStatus(original, '2028-01-11'), 'upcoming'); assert.equal(tripStatus(original, '2028-01-12'), 'in_progress'); assert.equal(tripStatus(original, '2028-01-19'), 'in_progress'); assert.equal(tripStatus(original, '2028-01-20'), 'past');
  assert.equal(JSON.stringify(original), snapshot); assert.equal(tripCalendarRange(trip('31 Feb 2028')), null);
  assert.equal(tripCalendarRange(trip('12-13 Marketing 2028')), null);
  const tentative = { ...trip('Maybe 2028-01-12'), start_date: '2027-01-01', end_date: '2027-01-03' }; assert.equal(tripCalendarRange(tentative), null); assert.equal(tripDateLabel(tentative), 'Maybe 2028-01-12');
  assert.deepEqual(tripCalendarRange({ ...trip(''), start_date: '2028-01-12', end_date: '2028-01-19' }), { start: '2028-01-12', end: '2028-01-19' });
});
test('dashboard orders dated upcoming trips before tentative trips without mutating stored status/dates', () => {
  const rows = [trip('Dates to be confirmed', 'tentative'), trip('20–22 Feb 2028', 'later'), trip('12–19 Jan 2028', 'nearest'), trip('1 Jan 2027', 'past')]; const before = JSON.stringify(rows);
  assert.deepEqual(chronologicalTrips(rows, '2028-01-01').map(value => value.id), ['nearest', 'later', 'tentative', 'past']); assert.equal(JSON.stringify(rows), before);
  assert.equal(calendarLabel('2028-01-12'), '12 Jan 2028'); assert.equal(destinationFlag('Italy'), '🇮🇹');
});
test('technical notes and JSON never reach displayed notes; metadata survives human edits', () => {
  const metadata = importManifest('abcdef', ['synthetic-source']);
  const notes = `Keep the ticket handy.\nFlight A3601. Airport local times: departure 2028-01-12T12:00.${metadata}\nAirport-local time entered in Travel Hub.`;
  assert.equal(visibleBookingNotes(notes), 'Keep the ticket handy.');
  const edited = mergeBookingNotes(notes, 'Bring a small bag.'); assert.equal(visibleBookingNotes(edited), 'Bring a small bag.'); assert.ok(edited.includes(metadata.trim())); assert.ok(edited.includes('Flight A3601.'));
  const json = JSON.stringify({ messageId: 'synthetic', sourceIds: ['synthetic-source'] }, null, 2); assert.equal(visibleBookingNotes(json), ''); assert.ok(mergeBookingNotes(json, 'Human note').includes(json));
  assert.equal(visibleBookingNotes(`Human note\n${json}\nSecond human note`), 'Human note\nSecond human note');
});
test('flight cards and derived itinerary share independent airport-local semantics, including day changes', () => {
  const flight = booking(); assert.deepEqual(flightLocalParts(flight, 'departure'), { date: '2028-01-12', time: '12:00' }); assert.deepEqual(flightLocalParts(flight, 'arrival'), { date: '2028-01-12', time: '16:00' });
  const items = tripItinerary([flight], []); assert.equal(items[0].time, '12:00'); assert.equal(items[1].time, '16:00'); assert.deepEqual(flightTimeWarnings(flight), []);
  const late = booking({ start_at: '2028-07-12T21:00:00Z', end_at: '2028-07-12T22:30:00Z' }); const dayChange = tripItinerary([late], []); assert.equal(dayChange[0].date, '2028-07-12'); assert.equal(dayChange[1].date, '2028-07-13');
});
test('historical inconsistencies and unknown airports are reported without changing timestamps', () => {
  const wrong = booking({ start_at: '2028-01-12T12:00:00Z' }); const before = JSON.stringify(wrong); assert.ok(flightTimeWarnings(wrong).some(value => value.includes('differs'))); assert.equal(JSON.stringify(wrong), before);
  const unknown = booking({ departure_location: 'ZZZ' }); assert.equal(flightLocalParts(unknown, 'departure'), null); assert.ok(flightTimeWarnings(unknown).some(value => value.includes('unknown')));
  assert.ok(flightTimeWarnings(booking({ notes: null, source_type: 'manual' })).length > 0);
});
test('editing a title preserves uncertain stored timestamps; verified corrections use airport-local conversion', () => {
  const unknown = booking({ departure_location: 'ZZZ', start_at: '2028-01-12T12:00:00+00:00' });
  assert.equal(editedFlightTime(unknown, '', 'ZZZ', 'departure').utc, unknown.start_at);
  assert.equal(editedFlightTime(unknown, '2028-01-12T14:00', 'ZZZ', 'departure').utc, null);
  assert.equal(editedFlightTime(unknown, '2028-01-12T14:00', 'BCN', 'departure').utc, '2028-01-12T13:00:00.000Z');
  const known = booking(); assert.equal(editedFlightTime(known, '2028-01-12T12:00', 'BCN', 'departure').utc, known.start_at);
});
test('one stay derives two itinerary entries with no invented times or duplicated records', () => {
  const stay = booking({ id: 'synthetic-hotel', booking_type: 'hotel', title: 'Example Hotel', start_at: null, end_at: null, notes: 'Human note', accommodation_details: { city: 'Madrid', address: 'Example Street', checkInDate: '2028-03-25', checkOutDate: '2028-03-28', checkInTime: '', checkOutTime: '', cancellationTerms: '', freeCancellationDeadline: '' } });
  const rows = [stay]; const before = JSON.stringify(rows); const entries = tripItinerary(rows, [{ id: 'event', title: 'Museum', event_date: '2028-03-26', start_time: '10:00', end_time: null, location: null, notes: null, url: null }]);
  assert.equal(entries.length, 3); assert.equal(entries[0].title, 'Check-in · Example Hotel'); assert.equal(entries[0].time, null); assert.equal(entries[2].title, 'Check-out · Example Hotel'); assert.equal(entries[2].recordId, stay.id); assert.equal(JSON.stringify(rows), before); assert.equal(rows.length, 1);
  assert.equal(tripItinerary([{ ...stay, status: 'cancelled' }], []).length, 0);
});
test('related notices require a thread, explicit reference or complete itinerary match', () => {
  const message = { id: 'confirmation', threadId: 'thread-a', classification: { kind: 'booking_confirmation', reason: '' }, flightBookings: [{ airline: 'Aegean Airlines', flightNumber: 'A3601', departureAirport: 'BCN', arrivalAirport: 'ATH', departureTime: '2028-01-12T12:00', arrivalTime: null, reservationNumber: null }] };
  const notice = { ...message, id: 'notice', threadId: 'thread-b', classification: { kind: 'schedule_change', reason: '' } };
  assert.equal(relatedBookingNotices(message, [notice]).length, 1);
  assert.equal(relatedBookingNotices(message, [{ ...notice, flightBookings: [{ ...notice.flightBookings[0], departureTime: '2028-01-19T12:00' }] }]).length, 0);
  assert.equal(relatedBookingNotices(message, [{ ...notice, flightBookings: [], threadId: 'thread-a', classification: { kind: 'cancellation', reason: '' } }]).length, 1);
  assert.equal(relatedBookingNotices(message, [{ ...notice, flightBookings: [], threadId: 'unrelated' }]).length, 0);
});

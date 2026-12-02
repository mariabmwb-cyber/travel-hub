/* eslint-disable @typescript-eslint/no-require-imports -- Pure TS compiled for the Node regression runner. */
const ts = require('typescript'), fs = require('node:fs');
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText, filename);
const { test } = require('node:test'), assert = require('node:assert/strict');
const { extractItineraryBooking } = require('../lib/itinerary-booking-assistance.ts');
const { emptyItineraryBooking, validateItineraryBooking, readItineraryBooking, writeItineraryBooking, itineraryBookingIdentity } = require('../lib/itinerary-booking.ts');
const { importReviewedItinerary, itineraryImportStatus } = require('../lib/itinerary-import.ts');
const { gmailMessageAssistance } = require('../lib/gmail-message-assistance.ts');
const { bookingImportStatus } = require('../lib/gmail-import-status.ts');
const { visibleBookingNotes } = require('../lib/booking-notes.ts');
const { tripItinerary, tripCountdown, tripDateWarning, itineraryDateLabel, airportLabel } = require('../lib/trip-presentation.ts');
const fixture = kind => fs.readFileSync(`${__dirname}/fixtures/${kind === 'activity' ? 'activity' : 'ground'}-synthetic.txt`, 'utf8');
const draft = kind => extractItineraryBooking(fixture(kind), kind);
const input = (kind, details = draft(kind), overrides = {}) => ({ userId: 'synthetic-user', tripId: 'synthetic-trip', messageId: kind === 'activity' ? 'abc1' : 'abc2', threadId: 'fedcba', kind, details, confirmed: true, ...overrides });
const source = { classification: { kind: 'other', reason: 'Unfamiliar message' }, cancelled: false };
function repo(owned = true) { const saved = []; return { saved, ownsTrip: async () => owned, existing: async keys => saved.filter(row => keys.includes(row.source_item_id)).map(row => row.source_item_id), insert: async rows => { saved.push(...rows); return null; }, forMessage: async () => saved }; }
test('synthetic concert and train confirmations prefill explicit values without provider-specific logic', () => {
  const event = draft('activity'); assert.equal(event.name, 'Example Evening Concert'); assert.equal(event.date, '2028-01-14'); assert.equal(event.startTime, '19:30'); assert.equal(event.price, '80.50'); assert.equal(event.currency, 'EUR'); assert.equal(event.seat, 'Sector A, seat 12'); assert.deepEqual(validateItineraryBooking(event, 'activity').errors, []);
  const train = draft('ground'); assert.equal(train.departure, 'Milan Centrale'); assert.equal(train.arrival, 'Verona Porta Nuova'); assert.equal(train.transportType, 'train'); assert.equal(train.serviceNumber, 'EX123'); assert.equal(train.arrivalDate, '2028-01-15'); assert.deepEqual(validateItineraryBooking(train, 'ground').errors, []);
});
test('partial and unknown confirmations remain manual, without guessed dates, times, prices or transport type', () => {
  const event = extractItineraryBooking('Event name: Example Museum\nNightly price: EUR 100\nDeposit: EUR 20', 'activity'); assert.equal(event.name, 'Example Museum'); assert.equal(event.date, ''); assert.equal(event.price, ''); assert.equal(event.startTime, '');
  const ground = extractItineraryBooking('From: Example station\nTo: Example museum\nDeparture date: 2028-01-12', 'ground'); assert.equal(ground.transportType, 'other'); assert.equal(ground.startTime, ''); assert.equal(ground.arrivalDate, '');
  assert.ok(validateItineraryBooking(event, 'activity').errors.length); event.date = '2028-01-14'; assert.deepEqual(validateItineraryBooking(event, 'activity').errors, []);
  assert.equal(extractItineraryBooking('Date: 2028-01-12\nEvent name: Museum', 'activity').date, '', 'An unqualified date may be a payment or email date');
  assert.equal(extractItineraryBooking('From: sender@example.invalid\nTo: passenger@example.invalid', 'ground').departure, '', 'Forwarded contact headers are not transport locations');
});
test('validation enforces required calendar fields and rejects invalid optional fields', () => {
  for (const kind of ['activity', 'ground']) assert.ok(validateItineraryBooking(emptyItineraryBooking(kind), kind).errors.length);
  for (const changes of [{ date: '2028-02-31' }, { startTime: '25:30' }, { price: '-1' }, { price: '12', currency: '' }, { currency: 'EUROS' }]) assert.ok(validateItineraryBooking({ ...draft('activity'), ...changes }, 'activity').errors.length);
  assert.ok(validateItineraryBooking({ ...draft('ground'), arrivalDate: '2028-01-14' }, 'ground').errors.length);
});
test('activity and ground imports reuse one booking row each, source links and persisted per-kind status', async () => {
  const repository = repo(); await importReviewedItinerary(repository, input('activity'), source); await importReviewedItinerary(repository, input('ground'), source);
  assert.equal(repository.saved.length, 2); assert.equal(repository.saved[0].booking_type, 'other'); assert.equal(repository.saved[1].booking_type, 'train');
  for (const row of repository.saved) { assert.equal(row.start_at, null); assert.equal(row.end_at, null); assert.equal(row.user_id, 'synthetic-user'); assert.equal(row.trip_id, 'synthetic-trip'); assert.equal(row.source_url, 'https://mail.google.com/mail/u/0/#all/fedcba'); assert.ok(!visibleBookingNotes(row.notes).includes('BOOKING_DETAILS_V1')); }
  assert.equal(itineraryImportStatus({ id: 'abc1' }, repository.saved, 'activity').length, 1); assert.equal(itineraryImportStatus({ id: 'abc2' }, repository.saved, 'ground').length, 1);
  assert.equal(bookingImportStatus({ id: 'abc1', threadId: 'fedcba' }, repository.saved).state, 'none');
  const entries = tripItinerary(repository.saved, []); assert.equal(entries.length, 3); assert.equal(entries[0].time, '19:30'); assert.equal(entries[1].time, '09:00'); assert.equal(entries[2].time, '10:15'); assert.equal(repository.saved.length, 2);
});
test('manual completion imports unknown activity and transport emails with optional values left empty', async () => {
  for (const kind of ['activity', 'ground']) {
    const repository = repo(), value = { ...emptyItineraryBooking(kind), name: kind === 'activity' ? 'Example Exhibition' : '', departure: kind === 'ground' ? 'Airport' : '', arrival: kind === 'ground' ? 'Hotel' : '', date: '2028-01-16' };
    await importReviewedItinerary(repository, input(kind, value), source); const stored = readItineraryBooking(repository.saved[0].notes); assert.equal(stored.startTime, ''); assert.equal(stored.endTime, ''); assert.equal(repository.saved[0].price, null); assert.equal(repository.saved[0].confirmation_number, null);
  }
});
test('repeat and cross-email imports deduplicate, including either relevant concurrent unique violation', async () => {
  for (const kind of ['activity', 'ground']) {
    const repository = repo(); await importReviewedItinerary(repository, input(kind), source); await importReviewedItinerary(repository, input(kind, { ...draft(kind), notes: 'Changed note' }), source); await importReviewedItinerary(repository, input(kind, draft(kind), { messageId: 'abc3' }), source); assert.equal(repository.saved.length, 1);
    assert.equal(repository.saved[0].source_item_id, itineraryBookingIdentity(draft(kind)));
  }
  for (const constraint of ['bookings_import_dedup', 'bookings_gmail_source_unique']) {
    const repository = repo(); repository.insert = async rows => { repository.saved.push(...rows); return { code: '23505', message: `unique constraint "${constraint}"` }; };
    const result = await importReviewedItinerary(repository, input('activity'), source); assert.equal(result.existing, 1); assert.equal(repository.saved.length, 1);
  }
  const bad = repo(); bad.insert = async () => ({ code: '23505', message: 'unique constraint "unrelated"' }); await assert.rejects(importReviewedItinerary(bad, input('activity'), source), /database rejected/);
});
test('ownership, explicit confirmation and cancellation/changes cannot be bypassed by choosing a new type', async () => {
  for (const kind of ['activity', 'ground']) {
    await assert.rejects(importReviewedItinerary(repo(false), input(kind), source)); await assert.rejects(importReviewedItinerary(repo(), input(kind, draft(kind), { confirmed: false }), source));
    for (const category of ['cancellation', 'schedule_change', 'modification', 'promotion', 'financial']) { const repository = repo(); await assert.rejects(importReviewedItinerary(repository, input(kind), { classification: { kind: category, reason: '' }, cancelled: false })); assert.equal(repository.saved.length, 0); }
  }
  const payload = text => ({ mimeType: 'text/plain', body: { data: Buffer.from(text).toString('base64url') } });
  for (const subject of ['Concert cancelled', 'Train cancellation', 'Your excursion has been cancelled']) assert.equal(gmailMessageAssistance(payload(fixture('activity')), { from: 'example.invalid', subject }).classification.kind, 'cancellation');
});
test('editing generic details preserves import manifest, replaces details once and never exposes machine notes', () => {
  const original = writeItineraryBooking('\nGMAIL_IMPORT_V1 {"messageId":"abc1","sourceIds":["activity:synthetic"]}', draft('activity'));
  const updated = writeItineraryBooking(original, { ...draft('activity'), date: '2028-01-20', notes: 'Bring the printed ticket.' });
  assert.equal(updated.split('BOOKING_DETAILS_V1').length, 2); assert.ok(updated.includes('GMAIL_IMPORT_V1')); assert.equal(readItineraryBooking(updated).date, '2028-01-20'); assert.equal(visibleBookingNotes(updated), 'Bring the printed ticket.');
});
test('countdowns, English weekdays, airport names and non-blocking date warnings are calendar-safe', () => {
  const trip = { dates: '12-19 Jan 2028' }; assert.equal(tripCountdown(trip, '2028-01-11'), 'Tomorrow'); assert.equal(tripCountdown(trip, '2028-01-10'), 'In 2 days'); assert.equal(tripCountdown({ dates: 'Dates to be confirmed' }, '2028-01-10'), null);
  assert.ok(itineraryDateLabel('2028-01-12').startsWith('Wednesday')); assert.equal(airportLabel('BCN'), 'Barcelona (BCN)'); assert.equal(airportLabel('ZZZ'), 'ZZZ');
  assert.ok(tripDateWarning(trip, ['2028-01-20'])); assert.equal(tripDateWarning(trip, ['2028-01-12']), null); assert.equal(trip.dates, '12-19 Jan 2028');
});

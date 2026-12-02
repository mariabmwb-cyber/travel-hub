/* eslint-disable @typescript-eslint/no-require-imports -- Pure TypeScript compiled in memory by Node tests. */
const ts = require('typescript'), fs = require('node:fs');
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText, filename);
const { test } = require('node:test'), assert = require('node:assert/strict');
const { extractAccommodationBookings, parseHotelDate, parseTotalPrice } = require('../lib/accommodation-parser.ts');
const { emptyAccommodation, validateAccommodation, accommodationNights, accommodationIdentity, activeAccommodation, accommodationDraftFromRow, legacyHotelDate } = require('../lib/accommodation.ts');
const { importReviewedAccommodation, accommodationImportStatus } = require('../lib/accommodation-import.ts');
const { bookingImportStatus } = require('../lib/gmail-import-status.ts');
const { classifyEmail, isBookingEmail, emailMetadataTypes } = require('../lib/gmail-classification.ts');
const payload = (body, mimeType = 'text/html') => ({ mimeType, body: { data: Buffer.from(body).toString('base64url') } });
const load = (name, from, subject) => extractAccommodationBookings(payload(fs.readFileSync(`${__dirname}/fixtures/${name}`, 'utf8'), name.endsWith('.txt') ? 'text/plain' : 'text/html'), { from, subject })[0];
const value = () => ({ ...emptyAccommodation(), propertyName: 'Example Hotel', city: 'Madrid', checkInDate: '2028-03-25', checkOutDate: '2028-03-28' });
const input = (accommodation = value()) => ({ userId: 'synthetic-user', messageId: 'abcdef', threadId: 'fedcba', tripId: 'synthetic-trip', confirmed: true, accommodation });
const source = { classification: { kind: 'potential_booking', reason: 'Synthetic confirmation' }, cancelled: false };
function repository() {
  const saved = []; return { saved, ownsTrip: async id => id === 'synthetic-trip', existing: async keys => saved.filter(row => keys.includes(row.source_item_id)).map(row => row.source_item_id), insert: async rows => { saved.push(...rows); return null; }, forMessage: async () => saved };
}
test('synthetic Booking.com JSON-LD preserves date-only stay, explicit total and cancellation deadline', () => {
  const row = load('booking-com-synthetic.html', 'noreply@booking.com', 'Your booking confirmation');
  assert.equal(row.propertyName, 'Example Harbour Hotel'); assert.equal(row.city, 'Barcelona'); assert.equal(row.checkInDate, '2028-03-25'); assert.equal(row.checkOutDate, '2028-03-28');
  assert.equal(row.checkInTime, ''); assert.equal(row.totalPrice, '420.50'); assert.equal(row.currency, 'EUR'); assert.equal(row.freeCancellationDeadline, '2028-03-23T18:00'); assert.equal(accommodationNights(row.checkInDate, row.checkOutDate), 3); assert.deepEqual(validateAccommodation(row).errors, []);
});
test('synthetic HRS HTML table parses German labels, dates, times and European total', () => {
  const row = load('hrs-synthetic.html', 'booking@hrs.de', 'Buchungsbestätigung');
  assert.equal(row.propertyName, 'Beispiel Stadthotel'); assert.equal(row.provider, 'HRS'); assert.equal(row.checkInDate, '2028-10-29'); assert.equal(row.checkOutDate, '2028-11-01'); assert.equal(row.checkInTime, '15:00'); assert.equal(row.checkOutTime, '11:00'); assert.equal(row.totalPrice, '1234.50'); assert.equal(row.freeCancellationDeadline, '2028-10-27T18:00'); assert.deepEqual(validateAccommodation(row).errors, []);
});
test('LodgingReservation microdata keeps explicit local clocks and does not require known senders', () => {
  const html = '<div itemscope itemtype="https://schema.org/LodgingReservation"><div itemprop="reservationFor" itemscope itemtype="https://schema.org/Hotel"><meta itemprop="name" content="Synthetic Microdata Hotel"></div><meta itemprop="checkinTime" content="2028-07-12T15:30:00+02:00"><meta itemprop="checkoutTime" content="2028-07-15T11:00:00+02:00"><meta itemprop="totalPrice" content="450.00"><meta itemprop="priceCurrency" content="EUR"></div>';
  const row = extractAccommodationBookings(payload(html), { from: 'unknown@example.invalid', subject: 'Your reservation' })[0];
  assert.equal(row.propertyName, 'Synthetic Microdata Hotel'); assert.equal(row.checkInDate, '2028-07-12'); assert.equal(row.checkInTime, '15:30'); assert.equal(row.checkOutTime, '11:00'); assert.equal(row.totalPrice, '450.00');
});
test('legacy timestamps retain previous local dates, while new calendar fields always take precedence', () => {
  const old = { title: 'Synthetic hotel', provider: null, confirmation_number: null, price: null, currency: null, location: 'Example address', notes: 'Optional note\nGMAIL_IMPORT_V1 {}', start_at: '2028-03-25T23:00:00Z', end_at: '2028-03-28T23:00:00Z' };
  assert.equal(accommodationDraftFromRow(old).checkInDate, legacyHotelDate(old.start_at)); assert.equal(accommodationDraftFromRow(old).notes, 'Optional note'); assert.equal(accommodationDraftFromRow(old).checkInTime, '');
  assert.equal(accommodationDraftFromRow({ ...old, accommodation_details: { checkInDate: '2028-03-27', checkOutDate: '2028-03-29' } }).checkInDate, '2028-03-27');
});
test('synthetic direct Spanish hotel confirmation uses no provider-domain allowlist', () => {
  const row = load('direct-hotel-synthetic.txt', 'reservas@example.invalid', 'Confirmación de reserva');
  assert.equal(row.propertyName, 'Hotel Ejemplo Jardín'); assert.equal(row.checkInDate, '2028-12-15'); assert.equal(row.checkOutDate, '2028-12-18'); assert.equal(row.checkInTime, '14:30'); assert.equal(row.checkOutTime, ''); assert.equal(row.provider, ''); assert.equal(row.totalPrice, '360.00'); assert.equal(row.freeCancellationDeadline, '2028-12-13');
  assert.deepEqual(validateAccommodation(row).errors, []);
});
test('calendar dates reject impossible/ambiguous values and nights survive DST and browser zones', () => {
  assert.equal(parseHotelDate('31.02.2028'), ''); assert.equal(parseHotelDate('03/04/2028'), ''); assert.equal(parseHotelDate('12/25/2028'), '2028-12-25'); assert.equal(parseHotelDate('25/12/2028'), '2028-12-25');
  assert.equal(parseHotelDate('March 25, 2028'), '2028-03-25'); assert.equal(parseHotelDate('25 März 2028'), '2028-03-25');
  assert.equal(accommodationNights('2028-03-25', '2028-03-28'), 3); assert.equal(accommodationNights('2028-10-28', '2028-10-31'), 3);
  assert.ok(activeAccommodation(value(), '2028-03-26')); assert.ok(!activeAccommodation(value(), '2028-03-29'));
  assert.ok(validateAccommodation({ ...value(), checkOutDate: '2028-03-25' }).errors.length); assert.ok(validateAccommodation({ ...value(), propertyName: '' }).errors.length);
});
test('totals require explicit total labels and unambiguous currency, not nightly prices/deposits/taxes', () => {
  assert.deepEqual(parseTotalPrice('EUR 1,234.56'), { totalPrice: '1234.56', currency: 'EUR' }); assert.equal(parseTotalPrice('$120.00').totalPrice, '');
  const row = extractAccommodationBookings(payload('<p>Hotel: Example Hotel</p><p>Check-in: 2028-03-25</p><p>Check-out: 2028-03-28</p><p>Nightly price: EUR 100</p><p>Deposit: EUR 50</p><p>Taxes: EUR 20</p>'), { from: 'example.invalid', subject: 'Booking confirmation' })[0];
  assert.equal(row.totalPrice, ''); assert.equal(row.currency, ''); assert.equal(row.checkInTime, '');
  assert.ok(validateAccommodation({ ...value(), totalPrice: '120', currency: '' }).errors.length);
  for (const total of ['Total taxes: EUR 20', 'Total: EUR 50 deposit', 'Total per night: EUR 100', 'Total amount due: EUR 80']) {
    const result = extractAccommodationBookings(payload(`<p>Hotel: Example Hotel</p><p>Check-in: 2028-03-25</p><p>Check-out: 2028-03-28</p><p>${total}</p>`), { from: 'example.invalid', subject: 'Booking confirmation' })[0];
    assert.equal(result.totalPrice, '', total);
  }
});
test('accommodation operational notices never become bookings even with reservation metadata or parsed stays', () => {
  const cases = [['Booking cancellation confirmation', 'cancellation'], ['Booking modified', 'modification'], ['Check-in instructions', 'check_in'], ['Upcoming stay', 'booking_reminder'], ['Review your stay', 'review_request'], ['Payment receipt', 'financial'], ['Exclusive hotel offers', 'promotion'], ['Buchungsänderung', 'modification'], ['Stornierungsbestätigung', 'cancellation'], ['Instrucciones de llegada', 'check_in']];
  for (const [subject, kind] of cases) { const result = classifyEmail({ from: 'hotel@example.invalid', subject, body: 'Hotel reservation details. Check-in: 2028-03-25', flightCount: 0, accommodationCount: 1, metadataTypes: ['LodgingReservation'] }); assert.equal(result.kind, kind, subject); assert.equal(isBookingEmail(result), false); }
  for (const subject of ['Booking confirmation: payment received', 'Confirmación de reserva', 'Buchungsbestätigung']) assert.ok(isBookingEmail(classifyEmail({ from: 'example.invalid', subject, body: 'Hotel. Check-in: 2028-03-25. Check-out: 2028-03-28. Total EUR 100.', flightCount: 0, accommodationCount: 1 })));
});
test('lodging metadata and partially recognized direct confirmations remain reviewable', () => {
  const types = emailMetadataTypes(payload('<script type="application/ld+json">{"@type":"LodgingReservation"}</script>')); assert.ok(types.includes('LodgingReservation'));
  const result = classifyEmail({ from: 'frontdesk@example.invalid', subject: 'Your reservation details', body: 'Hotel Example. Check-in date: not provided. Booking reference: synthetic.', flightCount: 0 }); assert.equal(result.kind, 'potential_booking');
});
test('body-level modification notices are blocked and flight hotel advertisements do not become stays', () => {
  assert.equal(classifyEmail({ from: 'hotel@example.invalid', subject: 'Your reservation details', body: 'Your reservation has been modified. Hotel Example. Check-in: 2028-03-25.', flightCount: 0 }).kind, 'modification');
  const flight = 'Booking confirmation. Flight FR100. Departure: 2028-03-25 12:00. Arrival: 2028-03-25 14:00. Find great hotel offers.';
  assert.deepEqual(extractAccommodationBookings(payload(flight, 'text/plain'), { from: 'ryanair.com', subject: 'Your booking confirmation' }), []);
});
test('review imports calendar details without fabricated timestamps and preserves Gmail ownership/source', async () => {
  const repo = repository(); const result = await importReviewedAccommodation(repo, input(), source); assert.equal(result.imported, 1);
  const row = repo.saved[0]; assert.equal(row.start_at, null); assert.equal(row.end_at, null); assert.equal(row.accommodation_details.checkInDate, '2028-03-25'); assert.equal(row.accommodation_details.checkInTime, ''); assert.equal(row.source_url, 'https://mail.google.com/mail/u/0/#all/fedcba'); assert.equal(row.user_id, 'synthetic-user');
  assert.equal(accommodationImportStatus({ id: 'abcdef' }, repo.saved).length, 1); assert.equal(bookingImportStatus({ id: 'abcdef' }, repo.saved).state, 'none');
  const repeat = await importReviewedAccommodation(repo, input({ ...value(), propertyName: 'Corrected name' }), source); assert.equal(repeat.imported, 0); assert.equal(repo.saved.length, 1);
  assert.equal(accommodationIdentity(value()), row.source_item_id);
});
test('invalid/incomplete, cancelled, modified or unconfirmed stays and other users trips never write', async () => {
  for (const [request, original] of [[input({ ...value(), checkInDate: '' }), source], [{ ...input(), confirmed: false }, source], [{ ...input(), tripId: 'other-user-trip' }, source], [input(), { ...source, cancelled: true }], [input(), { ...source, classification: { kind: 'modification', reason: '' } }]]) { const repo = repository(); await assert.rejects(importReviewedAccommodation(repo, request, original)); assert.equal(repo.saved.length, 0); }
});
test('both Gmail duplicate constraints reconcile races while unrelated errors are not masked', async () => {
  for (const name of ['bookings_import_dedup', 'bookings_gmail_source_unique']) { const repo = repository(); repo.insert = async rows => { repo.saved.push(...rows); return { code: '23505', message: `duplicate key value violates unique constraint "${name}"` }; }; const result = await importReviewedAccommodation(repo, input(), source); assert.equal(result.existing, 1); assert.equal(repo.saved.length, 1); }
  for (const error of [{ code: '23505', message: 'unique constraint "unrelated"' }, { code: '42501', message: 'RLS rejection' }, { code: 'PGRST204', message: 'missing column' }]) { const repo = repository(); repo.insert = async () => error; await assert.rejects(importReviewedAccommodation(repo, input(), source), error.code === 'PGRST204' ? /migration/ : /database rejected/); }
});

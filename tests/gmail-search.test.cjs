/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic route adapters and pure TS modules. */
const ts = require('typescript'), fs = require('node:fs'), vm = require('node:vm');
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText, filename);
const { test } = require('node:test'), assert = require('node:assert/strict');
const { gmailKeywordQuery, canReviewSelectedEmail, detectedBookingKind } = require('../lib/gmail-search.ts');
const { gmailMessageAssistance } = require('../lib/gmail-message-assistance.ts');
const { emptyAccommodation } = require('../lib/accommodation.ts');
const { importReviewedAccommodation } = require('../lib/accommodation-import.ts');
const { importReviewedBooking, emptySegment } = require('../lib/gmail-booking-review.ts');
const { classifyEmail } = require('../lib/gmail-classification.ts');
const payload = (text, subject = 'Unfamiliar confirmation') => ({ mimeType: 'text/plain', headers: [{ name: 'From', value: 'synthetic@example.invalid' }, { name: 'Subject', value: subject }, { name: 'Date', value: '2027-01-01' }], body: { data: Buffer.from(text).toString('base64url') } });

function routeHarness(readError) {
  const state = { lists: [], gets: [], connectionUsers: [], logs: [] };
  const compiled = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(`${__dirname}/../app/api/gmail/messages/route.ts`, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const dependencies = name => {
    if (name === 'server-only') return {};
    if (name === 'next/server') return { NextResponse: Response };
    if (name === 'googleapis') return { google: { auth: { OAuth2: class { setCredentials() {} } }, gmail: () => ({ users: { messages: {
      list: async parameters => { if (readError) throw readError; state.lists.push(parameters); return { data: parameters.pageToken ? { messages: [{ id: 'abc3', threadId: 'def3' }] } : { messages: [{ id: 'abc1', threadId: 'def1' }, { id: 'abc2', threadId: 'def2' }], nextPageToken: 'synthetic-next' } }; },
      get: async parameters => { state.gets.push(parameters); return { data: { id: parameters.id, threadId: 'def1', internalDate: '1830297600000', snippet: 'Synthetic preview only.', payload: parameters.id === 'abc2' ? payload('Car rental offers. Save on your next rental.', 'Car rental offers') : payload('Private original body not returned. No itinerary fields.') } }; },
    } } }) } };
    if (name.endsWith('/supabase-server')) return { getAuthenticatedUser: async token => token === 'invalid' ? null : { id: token } };
    if (name.endsWith('/supabase-admin')) return { supabaseAdmin: { from: () => { const query = { select: () => query, eq: (_column, id) => { state.connectionUsers.push(id); return query; }, single: async () => ({ data: { encrypted_refresh_token: 'synthetic-encrypted', google_email: 'synthetic@example.invalid' }, error: null }) }; return query; } } };
    if (name.endsWith('/gmail-encryption')) return { decryptGmailToken: () => 'synthetic-refresh' };
    if (name.endsWith('/booking-dates')) return { findBookingDates: () => [] };
    if (name.endsWith('/gmail-search')) return require('../lib/gmail-search.ts');
    if (name.endsWith('/gmail-message-assistance')) return { gmailMessageAssistance };
    if (name.endsWith('/gmail-safe-log')) return { logGmailError: (operation, error) => state.logs.push({ operation, ...require('../lib/gmail-safe-log.ts').gmailErrorDiagnostic(error) }) };
    if (name.endsWith('/itinerary-booking')) return require('../lib/itinerary-booking.ts');
    if (name.endsWith('/itinerary-import')) return require('../lib/itinerary-import.ts');
    throw new Error('Unexpected route dependency');
  };
  vm.runInNewContext('(function(require,module,exports,process,Response,Request,URL){' + code + '\n})', {})(dependencies, compiled, compiled.exports, { env: { NODE_ENV: 'test' } }, Response, Request, URL);
  const request = (body, user = 'synthetic-user') => compiled.exports.POST(new Request('http://localhost/api/gmail/messages', { method: 'POST', headers: { Authorization: `Bearer ${user}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
  return { state, request };
}
test('Gmail refresh/read failures never log provider names, token data or request configuration', async () => {
  const marker = 'SYNTHETIC-PRIVATE-REFRESH';
  const error = Object.assign(new Error(marker), { name: marker, code: marker, response: { status: 401, data: { error: 'invalid_grant', refresh_token: marker } }, config: { headers: { Authorization: marker }, data: marker } });
  const { state, request } = routeHarness(error); const response = await request({ q: 'Synthetic search' });
  assert.equal(response.status, 500); assert.ok(!(await response.text()).includes(marker));
  assert.deepEqual(state.logs, [{ operation: 'message_read', status: 401, code: 'invalid_grant' }]);
  assert.ok(!JSON.stringify(state.logs).includes(marker));
});

test('native Gmail keywords and advanced operators are passed through, with bounds and no automatic clauses', () => {
  for (const query of ['Aegean', 'hotel Milan', 'Booking.com', 'HRS', 'SYNTHETIC-REFERENCE', 'from:example.invalid "Example Hotel"']) assert.equal(gmailKeywordQuery(new URLSearchParams({ q: query })), query);
  assert.equal(gmailKeywordQuery(new URLSearchParams()), null);
  for (const q of ['', '  ', 'x'.repeat(1001), 'hotel\nMilan']) assert.throws(() => gmailKeywordQuery(new URLSearchParams({ q })));
});
test('targeted endpoint returns unknown and promotional matches, native pagination and private snippets', async () => {
  const { state, request } = routeHarness(); const response = await request({ q: 'hotel Milan' }); assert.equal(response.status, 200);
  const result = await response.json(); assert.equal(result.messages.length, 2); assert.equal(result.nextPageToken, 'synthetic-next');
  assert.equal(state.lists[0].q, 'hotel Milan'); assert.equal(result.messages[0].classification.kind, 'other'); assert.equal(result.messages[1].classification.kind, 'promotion');
  assert.equal(result.messages[0].snippet, 'Synthetic preview only.'); assert.ok(result.messages[0].date.startsWith('2028-')); assert.equal(result.messages[0].detectedKind, null);
  assert.ok(!JSON.stringify(result).includes('Private original body')); assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  await request({ q: 'hotel Milan', pageToken: 'synthetic-next' }); assert.equal(state.lists[1].pageToken, 'synthetic-next'); assert.equal(state.lists[1].q, 'hotel Milan');
  const before = state.gets.length; await request({ q: 'Aegean' }); assert.equal(state.gets.length, before, 'same-user message bodies are cached across queries');
  await request({ q: 'Aegean' }, 'second-synthetic-user'); assert.equal(state.gets.length, before + 2, 'cache is user-scoped');
});
test('invalid queries and authentication never trigger Gmail calls', async () => {
  const { request, state } = routeHarness();
  for (const body of [{}, { q: '' }, { q: 'x'.repeat(1001) }, { q: 'hotel', pageToken: 42 }, { q: 'hotel', pageToken: 'x'.repeat(2049) }]) assert.equal((await request(body)).status, 400);
  assert.equal((await request({ q: 'hotel' }, 'invalid')).status, 401); assert.equal(state.lists.length, 0); assert.equal(state.gets.length, 0);
});
test('booking kind is optional assistance, not a guess from generic hotel/service links', () => {
  assert.equal(detectedBookingKind([], []), null); assert.equal(detectedBookingKind([{ flightNumber: 'A3601' }], []), 'flight');
  assert.equal(detectedBookingKind([], [{ ...emptyAccommodation(), propertyName: 'Example hotel' }]), null);
  assert.equal(detectedBookingKind([], [{ ...emptyAccommodation(), checkInDate: '2028-03-25' }]), 'accommodation');
  for (const service of ['car rentals', 'Car hire', 'Hotels', 'Flights']) {
    const assistance = gmailMessageAssistance(payload(`Accommodation\n${service}\nManage booking`), { from: 'example.invalid', subject: 'Services' }); assert.deepEqual(assistance.stays, []);
  }
  assert.equal(classifyEmail({ from: 'example.invalid', subject: 'Car rental offers — save today', body: 'Accommodation. Car rentals.', flightCount: 0 }).kind, 'promotion');
});
test('parser failures leave original-message safety checks and manual completion available', () => {
  const flightParser = require('../lib/flight-booking-parser.ts'), stayParser = require('../lib/accommodation-parser.ts');
  const flight = flightParser.extractFlightBookings, stay = stayParser.extractAccommodationBookings;
  flightParser.extractFlightBookings = () => { throw new Error('Synthetic unsupported parser layout'); };
  stayParser.extractAccommodationBookings = () => { throw new Error('Synthetic unsupported parser layout'); };
  try {
    const unknown = gmailMessageAssistance(payload('No itinerary fields.'), { from: 'example.invalid', subject: 'Your booking confirmation' });
    assert.equal(unknown.reviewAllowed, true); assert.deepEqual(unknown.flights, []); assert.deepEqual(unknown.stays, []);
    const cancelled = gmailMessageAssistance(payload('Your booking has been cancelled.'), { from: 'example.invalid', subject: 'Booking cancellation confirmation' });
    assert.equal(cancelled.reviewAllowed, false); assert.equal(cancelled.classification.kind, 'cancellation');
  } finally { flightParser.extractFlightBookings = flight; stayParser.extractAccommodationBookings = stay; }
});
const flightDraft = () => ({ ...emptySegment(), flightNumber: 'A3601', departureAirport: 'BCN', arrivalAirport: 'ATH', departureDate: '2028-01-12', departureClock: '12:00', arrivalDate: '2028-01-12', arrivalClock: '16:00' });
const stayDraft = () => ({ ...emptyAccommodation(), propertyName: 'Synthetic hotel', checkInDate: '2028-03-25', checkOutDate: '2028-03-28' });
const input = () => ({ userId: 'synthetic-user', messageId: 'abcdef', tripId: 'synthetic-trip', confirmed: true });
const repository = (owned = true) => { const rows = []; return { rows, ownsTrip: async () => owned, existing: async keys => rows.filter(row => keys.includes(row.source_item_id)).map(row => row.source_item_id), forMessage: async () => rows, insert: async values => { rows.push(...values); return null; } }; };
test('explicit unknown-email selection supports both manual forms and preserves source deduplication', async () => {
  const source = { classification: { kind: 'other', reason: 'Unknown layout' }, flights: [], cancelled: false, selectedEmail: true };
  const flights = repository(); await importReviewedBooking(flights, { ...input(), segments: [flightDraft()] }, source); assert.equal(flights.rows.length, 1); assert.equal(flights.rows[0].trip_id, 'synthetic-trip');
  await importReviewedBooking(flights, { ...input(), segments: [flightDraft()] }, source); assert.equal(flights.rows.length, 1);
  const stays = repository(); await importReviewedAccommodation(stays, { ...input(), accommodation: stayDraft() }, source); await importReviewedAccommodation(stays, { ...input(), accommodation: stayDraft() }, source); assert.equal(stays.rows.length, 1);
  assert.equal(stays.rows[0].source_url, 'https://mail.google.com/mail/u/0/#all/abcdef');
  await assert.rejects(importReviewedBooking(repository(), { ...input(), segments: [flightDraft()] }, { ...source, selectedEmail: false }));
});
test('explicit selection never overrides known non-booking notices, cancellation, ownership or required fields', async () => {
  for (const kind of ['promotion', 'cancellation', 'modification', 'schedule_change', 'boarding_pass', 'check_in', 'booking_reminder', 'financial', 'review_request', 'ancillary']) {
    assert.equal(canReviewSelectedEmail({ kind, reason: '' }), false);
    const source = { classification: { kind, reason: '' }, flights: [], cancelled: false, selectedEmail: true };
    const repo = repository(); await assert.rejects(importReviewedBooking(repo, { ...input(), segments: [flightDraft()] }, source)); await assert.rejects(importReviewedAccommodation(repo, { ...input(), accommodation: stayDraft() }, source)); assert.equal(repo.rows.length, 0);
  }
  const source = { classification: { kind: 'other', reason: '' }, flights: [], cancelled: false, selectedEmail: true };
  for (const repo of [repository(false)]) { await assert.rejects(importReviewedBooking(repo, { ...input(), segments: [flightDraft()] }, source)); await assert.rejects(importReviewedAccommodation(repo, { ...input(), accommodation: stayDraft() }, source)); assert.equal(repo.rows.length, 0); }
  await assert.rejects(importReviewedBooking(repository(), { ...input(), segments: [emptySegment()] }, source)); await assert.rejects(importReviewedAccommodation(repository(), { ...input(), accommodation: emptyAccommodation() }, source));
  await assert.rejects(importReviewedAccommodation(repository(), { ...input(), accommodation: stayDraft() }, { ...source, cancelled: true }));
});
test('review endpoint reclassifies the authenticated Gmail source and ignores client cancellation overrides', async () => {
  const compiled = { exports: {} }; let writes = 0, gmailReads = 0;
  const code = ts.transpileModule(fs.readFileSync(`${__dirname}/../app/api/gmail/review-import/route.ts`, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const dependencies = name => {
    if (name === 'server-only') return {};
    if (name === 'googleapis') return { google: { auth: { OAuth2: class { setCredentials() {} } }, gmail: () => ({ users: { messages: { get: async () => { gmailReads++; return { data: { threadId: 'fedcba', payload: payload('Your reservation has been cancelled.', 'Booking cancellation confirmation') } }; } } } }) } };
    if (name === '@supabase/supabase-js') return { createClient: () => ({ from: () => { writes++; throw new Error('No booking query should be reached for this source'); } }) };
    if (name.endsWith('/supabase-server')) return { getAuthenticatedUser: async () => ({ id: 'synthetic-user' }) };
    if (name.endsWith('/supabase-admin')) return { supabaseAdmin: { from: () => { const query = { select: () => query, eq: () => query, single: async () => ({ data: { encrypted_refresh_token: 'synthetic' }, error: null }) }; return query; } } };
    if (name.endsWith('/gmail-encryption')) return { decryptGmailToken: () => 'synthetic-refresh' };
    if (name.endsWith('/gmail-message-assistance')) return { gmailMessageAssistance };
    if (name.endsWith('/itinerary-booking')) return require('../lib/itinerary-booking.ts');
    if (name.endsWith('/itinerary-import')) return require('../lib/itinerary-import.ts');
    if (name.endsWith('/accommodation')) return require('../lib/accommodation.ts');
    if (name.endsWith('/accommodation-import')) return require('../lib/accommodation-import.ts');
    if (name.endsWith('/gmail-booking-review')) return require('../lib/gmail-booking-review.ts');
    throw new Error('Unexpected dependency');
  };
  vm.runInNewContext('(function(require,module,exports,process,Response){' + code + '\n})', {})(dependencies, compiled, compiled.exports, { env: {} }, Response);
  const response = await compiled.exports.POST(new Request('http://localhost/api/gmail/review-import', { method: 'POST', headers: { Authorization: 'Bearer synthetic-session', 'Content-Type': 'application/json' }, body: JSON.stringify({ messageId: 'abcdef', tripId: '11111111-1111-4111-8111-111111111111', bookingType: 'accommodation', accommodation: stayDraft(), selectedEmail: true, confirmed: true, cancelled: false, classification: { kind: 'booking_confirmation' }, userId: 'foreign-user' }) }));
  assert.equal(response.status, 400); assert.equal(gmailReads, 1); assert.equal(writes, 0);
});

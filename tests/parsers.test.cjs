/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS test runner compiles TS in memory. */
// Compile pure TS modules in memory; no extra test dependency or emitted files.
const ts = require('typescript');
const fs = require('node:fs');
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText, filename);
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { extractFlightBookings, isCancellation } = require('../lib/flight-booking-parser.ts');
const { bookingIdentity } = require('../lib/booking-identity.ts');
const { isGmailSourceDuplicate } = require('../lib/gmail-import-error.ts');
const { isObviousMarketing } = require('../lib/gmail-marketing.ts');
const { classifyEmail, isBookingEmail, canImportEmail, emailMetadataTypes } = require('../lib/gmail-classification.ts');
const { createDiagnosticFixture, diagnosticPayload, redactDiagnosticHtml, redactDiagnosticText } = require('../lib/gmail-diagnostic.ts');
const { resolveFlightTime, flightDisplayParts, airportTimeZone } = require('../lib/flight-times.ts');
const { isCompleteFlight, isUpcomingImportableFlight } = require('../lib/flight-discovery.ts');
const { emptySegment, buildParsingAssessment, validateReviewSegments, importReviewedBooking } = require('../lib/gmail-booking-review.ts');
const { bookingImportStatus, importManifest, recordsForMessage } = require('../lib/gmail-import-status.ts');
const fixture = name => fs.readFileSync(`${__dirname}/fixtures/${name}`, 'utf8');
const payload = (text, mimeType = 'text/plain') => ({ mimeType, body: { data: Buffer.from(text).toString('base64url') } });

const reviewedDraft = (overrides = {}) => ({ ...emptySegment(), airline: 'Aegean Airlines', flightNumber: 'A3601', departureAirport: 'BCN', arrivalAirport: 'SKG', departureDate: '2028-01-12', departureClock: '20:40', arrivalDate: '2028-01-12', arrivalClock: '23:20', ...overrides });
const reviewedSource = { classification: { kind: 'potential_booking', reason: 'Needs review' }, flights: [], cancelled: false };
const reviewInput = (segments = [reviewedDraft()]) => ({ userId: 'user', messageId: 'abcdef', threadId: 'fedcba', tripId: 'trip', confirmed: true, segments });

test('persisted manual import is complete independently of parser success after reload', async () => {
  const repo = memoryReviewRepo(); repo.forMessage = async () => repo.saved;
  await importReviewedBooking(repo, reviewInput(), reviewedSource);
  const noParsing = buildParsingAssessment([], reviewedSource.classification);
  const status = bookingImportStatus({ id: 'abcdef', threadId: 'fedcba' }, repo.saved, noParsing);
  assert.equal(status.state, 'complete'); assert.equal(status.bookings.length, 1); assert.equal(status.remaining.length, 0);
  const retry = await importReviewedBooking(repo, reviewInput([reviewedDraft({ flightNumber: 'A3999' })]), reviewedSource);
  assert.equal(retry.imported, 0); assert.equal(repo.saved.length, 1);
});

test('partial multi-segment imports exclude saved segments and complete only after remaining import', async () => {
  const drafts = [reviewedDraft(), reviewedDraft({ flightNumber: 'A3602', departureDate: '2028-01-19', arrivalDate: '2028-01-19' })];
  const source = { ...reviewedSource, flights: validateReviewSegments(drafts).flights };
  const repo = memoryReviewRepo(); repo.forMessage = async () => repo.saved;
  await importReviewedBooking(repo, reviewInput([drafts[0]]), source);
  const assessment = buildParsingAssessment(source.flights, source.classification);
  const partial = bookingImportStatus({ id: 'abcdef', threadId: 'fedcba' }, repo.saved, assessment);
  assert.equal(partial.state, 'partial'); assert.equal(partial.remaining.length, 1); assert.equal(partial.remaining[0].values.flightNumber, 'A3602');
  await importReviewedBooking(repo, reviewInput([drafts[1]]), source);
  assert.equal(bookingImportStatus({ id: 'abcdef', threadId: 'fedcba' }, repo.saved, buildParsingAssessment([], source.classification)).state, 'complete');
  assert.equal(repo.saved.length, 2);
});

test('legacy manual imports remain identifiable by Gmail links, without modifying historical rows', () => {
  const segment = reviewedDraft(); const parsed = validateReviewSegments([segment]).flights[0];
  const saved = { source_item_id: bookingIdentity('abcdef', parsed), source_url: 'https://mail.google.com/mail/u/0/#all/fedcba', notes: 'Flight A3601. Manually reviewed from Gmail.' };
  const before = JSON.stringify(saved);
  assert.equal(bookingImportStatus({ id: 'abcdef', threadId: 'fedcba' }, [saved], buildParsingAssessment([parsed], reviewedSource.classification)).state, 'complete');
  assert.equal(bookingImportStatus({ id: 'abcdef', threadId: 'fedcba' }, [saved], buildParsingAssessment([], reviewedSource.classification)).state, 'unknown');
  assert.equal(JSON.stringify(saved), before);
  const changedParser = buildParsingAssessment([{ ...parsed, flightNumber: 'A3999' }], reviewedSource.classification);
  const uncertain = bookingImportStatus({ id: 'abcdef', threadId: 'fedcba' }, [saved], changedParser);
  assert.equal(uncertain.state, 'unknown'); assert.equal(uncertain.remaining.length, 0);
  const separate = { ...saved, notes: saved.notes + importManifest('123abc', [saved.source_item_id]) };
  assert.equal(recordsForMessage({ id: 'abcdef', threadId: 'fedcba' }, [separate]).length, 0);
});

test('financial notices are excluded even with generic booking links; new confirmations with payments remain bookings', () => {
  const classify = (subject, body = '', flightCount = 0) => classifyEmail({ from: 'Wizz Air Customer Service <customer@wizzair.com>', subject, body, flightCount });
  for (const subject of ['WIZZ Credit processed', 'Refund confirmation', 'Voucher issued', 'Account balance notification', 'Payment receipt', 'Flight payment receipt']) {
    const classification = classify(subject, 'Manage your booking. Booking reference EXAMPLE.');
    assert.equal(classification.kind, 'financial', subject); assert.equal(isBookingEmail(classification), false); assert.equal(canImportEmail(classification), false);
  }
  assert.equal(classify('Booking confirmation', 'Payment received. Paid using WIZZ credit.').kind, 'booking_confirmation');
  assert.equal(classify('Booking confirmation and payment receipt', 'Departure 12:30', 1).kind, 'booking_confirmation');
  assert.equal(classify('E-ticket receipt', 'New flight itinerary', 1).kind, 'booking_confirmation');
  assert.equal(classify('Payment receipt', 'New flight itinerary', 1).kind, 'booking_confirmation');
  assert.equal(classify('WIZZ Credit processing', 'Booking reference EXAMPLE', 1).kind, 'financial');
});

test('server assessment exposes only safe itinerary fields and preserves partial clocks without inventing dates', () => {
  const flight = { airline: 'Aegean Airlines', flightNumber: 'A3 601', departureAirport: 'BCN', arrivalAirport: null, departureTime: null, arrivalTime: null, departureLocalTime: '20:40', arrivalLocalTime: '23:20', reservationNumber: 'PRIVATE123', passenger: 'Jane Example', rawBody: 'PRIVATE BODY', email: 'jane@example.test' };
  const assessment = buildParsingAssessment([flight], reviewedSource.classification);
  assert.equal(assessment.segments[0].values.flightNumber, 'A3601');
  assert.equal(assessment.segments[0].values.departureClock, '20:40');
  assert.equal(assessment.segments[0].values.departureDate, '');
  assert.ok(assessment.segments[0].missing.includes('Departure date'));
  for (const privateValue of ['PRIVATE123', 'Jane Example', 'PRIVATE BODY', 'jane@example.test']) assert.equal(JSON.stringify(assessment).includes(privateValue), false);
  const unknown = buildParsingAssessment([{ ...flight, airline: 'Jane Example', departureAirport: 'Private address', flightNumber: '12345' }], reviewedSource.classification);
  assert.equal(unknown.segments[0].values.airline, ''); assert.equal(unknown.segments[0].values.departureAirport, ''); assert.equal(unknown.segments[0].values.flightNumber, '');
  assert.equal(buildParsingAssessment([], reviewedSource.classification).segments.length, 0);
});

test('review validation accepts corrected segments and enforces real dates, airports, flight numbers and chronology', () => {
  const good = validateReviewSegments([reviewedDraft({ flightNumber: 'a3 601', departureAirport: 'bcn' })]);
  assert.deepEqual(good.errors, []); assert.equal(good.flights[0].flightNumber, 'A3601'); assert.equal(good.flights[0].departureAirport, 'BCN');
  for (const correction of [{ departureDate: '' }, { flightNumber: '' }, { flightNumber: '12345' }, { departureDate: '2028-02-31' }, { departureClock: '25:00' }, { arrivalClock: '19:00' }, { departureAirport: 'Barcelona' }, { arrivalAirport: 'BCN' }, { departureOffset: '+99:00' }]) assert.ok(validateReviewSegments([reviewedDraft(correction)]).errors.length > 0);
  assert.ok(validateReviewSegments([]).errors.length > 0);
  assert.ok(validateReviewSegments([reviewedDraft(), reviewedDraft()]).errors.some(error => error.includes('more than once')));
  assert.deepEqual(validateReviewSegments([reviewedDraft({ departureAirport: 'ATH', arrivalAirport: 'BCN', departureClock: '22:00', arrivalClock: '21:30' })]).errors, []);
});

test('review refuses unknown zones and DST ambiguity unless the user supplies an explicit valid offset', () => {
  assert.ok(validateReviewSegments([reviewedDraft({ departureAirport: 'AAA' })]).errors.length > 0);
  assert.deepEqual(validateReviewSegments([reviewedDraft({ departureAirport: 'AAA', departureOffset: '+01:00' })]).errors, []);
  assert.ok(validateReviewSegments([reviewedDraft({ departureDate: '2028-10-29', departureClock: '02:30', arrivalDate: '2028-10-29', arrivalClock: '05:30' })]).errors.length > 0);
  assert.deepEqual(validateReviewSegments([reviewedDraft({ departureDate: '2028-10-29', departureClock: '02:30', departureOffset: '+02:00', arrivalDate: '2028-10-29', arrivalClock: '05:30' })]).errors, []);
});

function memoryReviewRepo() {
  const saved = [];
  return { saved, ownsTrip: async id => id === 'trip', existing: async keys => saved.filter(row => keys.includes(row.source_item_id)).map(row => row.source_item_id), insert: async rows => { saved.push(...rows); return null; } };
}

test('review imports added/corrected segments in one batch with local-time conversion and original Gmail links', async () => {
  const repo = memoryReviewRepo();
  let batches = 0; const insert = repo.insert; repo.insert = async rows => { batches++; return insert(rows); };
  const drafts = [reviewedDraft(), reviewedDraft({ flightNumber: 'A3602', departureAirport: 'SKG', arrivalAirport: 'BCN', departureDate: '2028-01-19', arrivalDate: '2028-01-19', departureClock: '16:40', arrivalClock: '17:55' })];
  const result = await importReviewedBooking(repo, reviewInput(drafts), reviewedSource);
  assert.equal(result.imported, 2); assert.equal(batches, 1); assert.equal(repo.saved.length, 2);
  assert.equal(repo.saved[0].start_at, '2028-01-12T19:40:00.000Z'); assert.equal(repo.saved[0].end_at, '2028-01-12T21:20:00.000Z');
  assert.equal(repo.saved[0].source_url, 'https://mail.google.com/mail/u/0/#all/fedcba');
  assert.equal(repo.saved[0].source_type, 'gmail'); assert.equal(repo.saved[0].trip_id, 'trip');
  const repeated = await importReviewedBooking(repo, reviewInput(drafts), reviewedSource);
  assert.equal(repeated.existing, 2); assert.equal(repeated.imported, 0); assert.equal(batches, 1);
});

test('review blocks invalid batches, missing confirmation, other users trips and source cancellation before any write', async () => {
  const repo = memoryReviewRepo();
  await assert.rejects(importReviewedBooking(repo, reviewInput([reviewedDraft(), reviewedDraft({ departureDate: '' })]), reviewedSource), /Segment 2/);
  await assert.rejects(importReviewedBooking(repo, { ...reviewInput(), confirmed: false }, reviewedSource), /Confirm/);
  await assert.rejects(importReviewedBooking(repo, { ...reviewInput(), tripId: 'someone-else' }, reviewedSource), /belonging to your account/);
  for (const kind of ['cancellation', 'schedule_change', 'promotion', 'boarding_pass', 'check_in', 'ancillary', 'other']) await assert.rejects(importReviewedBooking(repo, reviewInput(), { ...reviewedSource, classification: { kind, reason: '' } }), /cannot create/);
  await assert.rejects(importReviewedBooking(repo, reviewInput(), { ...reviewedSource, cancelled: true }), /cannot create/);
  await assert.rejects(importReviewedBooking(repo, reviewInput(), { ...reviewedSource, flights: [{ cancelled: true }] }), /cannot create/);
  assert.equal(repo.saved.length, 0);
});

test('review reconciles either relevant unique index race without duplicating or changing existing bookings', async () => {
  for (const constraint of ['bookings_import_dedup', 'bookings_gmail_source_unique']) {
    const repo = memoryReviewRepo(); let calls = 0;
    repo.insert = async rows => { calls++; repo.saved.push(...rows); return { code: '23505', message: `duplicate key value violates unique constraint "${constraint}"` }; };
    const result = await importReviewedBooking(repo, reviewInput(), reviewedSource);
    assert.equal(calls, 1); assert.equal(repo.saved.length, 1); assert.equal(result.imported, 0); assert.equal(result.existing, 1);
  }
  const repo = memoryReviewRepo(); repo.insert = async () => ({ code: '23505', message: 'duplicate key value violates unique constraint "bookings_pkey"' });
  await assert.rejects(importReviewedBooking(repo, reviewInput(), reviewedSource), /database rejected/);
  assert.equal(repo.saved.length, 0);
});

test('review preserves a known source reference for identity but never exposes it in assessment', async () => {
  const original = { ...validateReviewSegments([reviewedDraft()]).flights[0], reservationNumber: 'PRIVATE123' };
  const source = { ...reviewedSource, flights: [original] };
  const repo = memoryReviewRepo();
  await importReviewedBooking(repo, reviewInput(), source);
  assert.equal(repo.saved[0].source_item_id, bookingIdentity('abcdef', original));
  assert.equal(repo.saved[0].confirmation_number, 'PRIVATE123');
  assert.equal(JSON.stringify(buildParsingAssessment(source.flights, source.classification)).includes('PRIVATE123'), false);
});

test('review can remove a detected segment and add a replacement without modifying the source', async () => {
  const original = validateReviewSegments([reviewedDraft(), reviewedDraft({ flightNumber: 'A3602' })]).flights;
  const source = { ...reviewedSource, flights: original };
  const repo = memoryReviewRepo();
  const result = await importReviewedBooking(repo, reviewInput([reviewedDraft({ flightNumber: 'A3603' })]), source);
  assert.equal(result.imported, 1); assert.equal(repo.saved[0].notes.includes('A3603'), true);
  assert.equal(original.length, 2); assert.equal(original[0].flightNumber, 'A3601');
});

test('review skips existing and legacy imports while atomically inserting only new segments', async () => {
  const draft = reviewedDraft(); const original = validateReviewSegments([draft]).flights[0];
  const repo = memoryReviewRepo();
  repo.saved.push({ source_item_id: `${'abcdef'}:${original.flightNumber}:${original.departureTime}:${original.departureAirport}`, trip_id: 'original-trip' });
  const result = await importReviewedBooking(repo, reviewInput([draft, reviewedDraft({ flightNumber: 'A3602' })]), reviewedSource);
  assert.equal(result.imported, 1); assert.equal(result.existing, 1);
  assert.equal(repo.saved[0].trip_id, 'original-trip'); assert.equal(repo.saved.length, 2);
});

test('persistent relevant duplicate conflicts surface an error instead of claiming success', async () => {
  const repo = memoryReviewRepo(); let attempts = 0;
  repo.insert = async () => { attempts++; return { code: '23505', message: 'duplicate key value violates unique constraint "bookings_import_dedup"' }; };
  await assert.rejects(importReviewedBooking(repo, reviewInput(), reviewedSource), /could not be reconciled/);
  assert.equal(attempts, 3); assert.equal(repo.saved.length, 0);
});

test('fresh Aegean matrix structure: complete future segments go to importable results', () => {
  const flights = extractFlightBookings(payload(fixture('aegean-matrix-layout.html'), 'text/html'));
  assert.equal(flights.length, 2);
  assert.deepEqual(flights.map(f => [f.flightNumber, f.departureAirport, f.arrivalAirport]), [['A3601', 'BCN', 'SKG'], ['A3602', 'SKG', 'BCN']]);
  assert.equal(flights[0].departureTime, '2028-05-12T20:40'); assert.equal(flights[0].arrivalTime, '2028-05-12T23:20');
  assert.equal(flights[1].departureTime, '2028-05-19T16:40'); assert.equal(flights[1].arrivalTime, '2028-05-19T17:55');
  const classification = classifyEmail({ from: 'AEGEAN', subject: 'Booking confirmation', body: '', flightCount: flights.length });
  assert.ok(flights.every(f => isCompleteFlight(f) && isUpcomingImportableFlight(f, classification, '2028-01-01')));
  assert.equal(isUpcomingImportableFlight(flights[0], classification, '2029-01-01'), false);
  assert.equal(isUpcomingImportableFlight(flights[0], { kind: 'schedule_change', reason: '' }, '2028-01-01'), false);
});

test('Aegean matrix redaction retains separate date columns and airport codes', () => {
  const source = payload(fixture('aegean-matrix-layout.html'), 'text/html');
  const diagnostic = createDiagnosticFixture(source, 'aegean', [], { itineraryOnly: true });
  const flights = extractFlightBookings(diagnosticPayload(diagnostic.payload));
  assert.ok(flights.length === 2 && flights.every(isCompleteFlight));
});

test('missing matrix dates remain unknown rather than being inferred from the other column', () => {
  const html = fixture('aegean-matrix-layout.html').replace('Date: 12 May 2028', 'REDACTED');
  const [flight] = extractFlightBookings(payload(html, 'text/html'));
  assert.equal(flight.departureTime, null); assert.equal(flight.arrivalTime, '2028-05-12T23:20');
  assert.equal(isCompleteFlight(flight), false);
});

test('Spain/Greece local airport times convert independently in winter and summer', () => {
  assert.equal(resolveFlightTime('2028-01-12T20:40', 'BCN').utc, '2028-01-12T19:40:00.000Z');
  assert.equal(resolveFlightTime('2028-01-12T23:20', 'SKG').utc, '2028-01-12T21:20:00.000Z');
  assert.equal(resolveFlightTime('2028-07-12T20:40', 'BCN').utc, '2028-07-12T18:40:00.000Z');
  assert.equal(resolveFlightTime('2028-07-12T23:20', 'SKG').utc, '2028-07-12T20:20:00.000Z');
  assert.equal(resolveFlightTime('2028-07-19T16:40', 'SKG').utc, '2028-07-19T13:40:00.000Z');
  assert.equal(resolveFlightTime('2028-07-19T17:55', 'BCN').utc, '2028-07-19T15:55:00.000Z');
  assert.equal(resolveFlightTime('2028-07-12T20:40', 'LPA').utc, '2028-07-12T19:40:00.000Z');
  assert.equal(airportTimeZone('ATH'), 'Europe/Athens');
  assert.deepEqual(flightDisplayParts('2028-07-12T20:20:00Z', 'SKG'), { date: '2028-07-12', time: '23:20' });
});

test('timezone conversion preserves explicit offsets and refuses unknown zones or DST gaps/overlaps', () => {
  assert.equal(resolveFlightTime('2028-01-12T20:40+01:00', 'UNKNOWN').utc, '2028-01-12T19:40:00.000Z');
  assert.equal(resolveFlightTime('2028-01-12T20:40', 'UNKNOWN').utc, null);
  assert.equal(resolveFlightTime('2028-03-26T02:30', 'BCN').utc, null);
  assert.equal(resolveFlightTime('2028-10-29T02:30', 'BCN').utc, null);
  assert.equal(resolveFlightTime('2028-03-26T03:30', 'ATH').utc, null);
  assert.equal(resolveFlightTime('2028-10-29T03:30', 'ATH').utc, null);
  assert.equal(resolveFlightTime('2028-02-31T12:00', 'BCN').utc, null);
  assert.equal(resolveFlightTime('2028-01-12T20:40:00.125+01:00', 'BCN').utc, '2028-01-12T19:40:00.125Z');
  assert.equal(resolveFlightTime('2028-01-12T20:40:00.125', 'BCN').utc, '2028-01-12T19:40:00.125Z');
});

test('real Wizz table layout: two columns bind airports and dates to the segment', () => {
  const [flight] = extractFlightBookings(payload(fixture('wizz-real-layout.html'), 'text/html'));
  assert.equal(flight.flightNumber, 'W61234'); assert.equal(flight.departureAirport, 'BUD');
  assert.equal(flight.arrivalAirport, 'LTN'); assert.equal(flight.departureTime, '2028-05-12T10:30');
  assert.equal(flight.arrivalTime, '2028-05-12T12:30'); assert.equal(flight.reservationNumber, null);
});

test('real Aegean table layout: retain both segments and clock times without inventing redacted dates/airports', () => {
  const flights = extractFlightBookings(payload(fixture('aegean-real-layout.html'), 'text/html'));
  assert.equal(flights.length, 2); assert.equal(flights[0].flightNumber, 'A3601'); assert.equal(flights[1].flightNumber, 'A3602');
  assert.equal(flights[0].departureLocalTime, '21:15'); assert.equal(flights[0].arrivalLocalTime, '23:45');
  assert.equal(flights[1].departureLocalTime, '09:20'); assert.equal(flights[1].arrivalLocalTime, '11:10');
  for (const flight of flights) for (const field of ['departureTime', 'arrivalTime', 'departureAirport', 'arrivalAirport', 'reservationNumber']) assert.equal(flight[field], null);
});

test('Wizz multiple segment tables do not consume unrelated footer dates; invalid dates stay missing', () => {
  const html = fixture('wizz-real-layout.html');
  const second = html.replace('W6 1234', 'W6 4321').replaceAll('12/05/2028', '31/02/2028');
  const flights = extractFlightBookings(payload(html + second + '<p>Payment 01/01/2028 08:00</p>', 'text/html'));
  assert.equal(flights.length, 2); assert.equal(flights[1].departureTime, null); assert.equal(flights[1].arrivalTime, null);
});

const localDirectory = `${__dirname}/../.local/gmail-fixtures`;
const localFixtures = fs.existsSync(localDirectory) ? fs.readdirSync(localDirectory).filter(name => /\.gmail-diagnostic\.json(?:\.json)?$/.test(name)) : [];
test('reviewed local diagnostics produce complete Wizz and partial Aegean segments (no private output)', { skip: localFixtures.length === 0 }, () => {
  for (const name of localFixtures) {
    let sample;
    try { sample = JSON.parse(fs.readFileSync(`${localDirectory}/${name}`, 'utf8')); }
    catch { throw new Error('A local diagnostic fixture is not valid JSON; content omitted for privacy.'); }
    const flights = extractFlightBookings(diagnosticPayload(sample.payload));
    assert.ok(flights.length > 0, 'Local fixture must yield segments');
    if (sample.airline === 'wizz') assert.ok(flights.every(f => f.flightNumber && f.departureAirport && f.arrivalAirport && f.departureTime && f.arrivalTime), 'Wizz itinerary fields survived');
    if (sample.airline === 'aegean') assert.ok(flights.length >= 1 && flights.every(f => f.flightNumber && f.departureLocalTime && f.arrivalLocalTime), 'Aegean segments retain flight numbers and clocks');
  }
});

test('Wizz table midnight arrival uses its explicit next-day date, and alternatives deduplicate', () => {
  const html = fixture('wizz-real-layout.html').replace('12/05/2028 10:30', '12/05/2028 23:30').replace('12/05/2028 12:30', '13/05/2028 01:30');
  const part = payload(html, 'text/html');
  const flights = extractFlightBookings({ parts: [part, part] });
  assert.equal(flights.length, 1); assert.equal(flights[0].arrivalTime, '2028-05-13T01:30');
  assert.equal(isObviousMarketing('Special offers', html, flights.length > 0), false);
  const [cancelled] = extractFlightBookings(payload(html + '<p>Your flight has been cancelled</p>', 'text/html'));
  assert.equal(cancelled.cancelled, true);
});

test('a missing arrival cell does not discard or shift the known departure', () => {
  const html = fixture('wizz-real-layout.html').replace('12/05/2028 12:30', 'REDACTED');
  const [flight] = extractFlightBookings(payload(html, 'text/html'));
  assert.equal(flight.departureTime, '2028-05-12T10:30'); assert.equal(flight.arrivalTime, null);
});

test('only the Gmail source unique violation counts as already imported', () => {
  const message = 'duplicate key value violates unique constraint "bookings_gmail_source_unique"';
  assert.equal(isGmailSourceDuplicate({ code: '23505', message }), true);
  assert.equal(isGmailSourceDuplicate({ code: '23505', message: message.replace('bookings_gmail_source_unique', 'bookings_import_dedup') }), true);
  for (const other of ['bookings_pkey', 'other_unique', 'bookings_gmail_source_unique_old']) {
    assert.equal(isGmailSourceDuplicate({ code: '23505', message: message.replace('bookings_gmail_source_unique', other) }), false);
  }
  assert.equal(isGmailSourceDuplicate({ code: '23505', message: 'duplicate key' }), false);
  assert.equal(isGmailSourceDuplicate({ code: '42501', message }), false);
  assert.equal(isGmailSourceDuplicate({ code: '23505', message: message.replace('bookings_gmail_source_unique', 'bookings_import_dedup_old') }), false);
  assert.equal(isGmailSourceDuplicate({ code: '23503', message: message.replace('bookings_gmail_source_unique', 'bookings_import_dedup') }), false);
});

test('email classification distinguishes all discovery categories using combined signals', () => {
  const classify = (subject, body = '', extra = {}) => classifyEmail({ from: 'AEGEAN <notice@aegeanair.com>', subject, body, flightCount: 0, ...extra });
  const examples = [
    ['Your booking confirmation', 'Choose seats in our latest offers', 'booking_confirmation'],
    ['Travel documents', 'Booking reference: EXAMPLE. Departure 10:30', 'potential_booking'],
    ['Special offers for your next trip', 'Manage your booking. Flight details. Unsubscribe', 'promotion'],
    ['Your boarding pass', 'Booking reference EXAMPLE. Flight A3601', 'boarding_pass'],
    ['Check-in is open', 'Your booking confirmation is available', 'check_in'],
    ['Choose your seat', 'Booking reference EXAMPLE', 'ancillary'],
    ['Your flight has been cancelled', 'Booking confirmation details', 'cancellation'],
    ['Updated itinerary', 'A new flight time', 'schedule_change'],
    ['Account password reset', 'Airline account settings', 'other'],
  ];
  for (const [subject, body, kind] of examples) assert.equal(classify(subject, body).kind, kind);
  assert.equal(classify('Important message', 'Your booking reference and departure are attached.').kind, 'potential_booking');
  assert.equal(classify('Travel documents', '', { from: 'sender@example.test', metadataTypes: ['FlightReservation'] }).kind, 'booking_confirmation');
  assert.equal(classify('Flight booking confirmation', '', { metadataTypes: ['BoardingPass'], flightCount: 1 }).kind, 'boarding_pass');
  assert.equal(classify('Trip', '', { metadataTypes: ['ReservationCancelled'], flightCount: 1 }).kind, 'cancellation');
  assert.equal(classify('AEGEAN news', 'Hello from your airline').kind, 'other');
});

test('operational messages remain nonimportable even with parsed flights or reservation metadata', () => {
  for (const subject of ['Your boarding pass', 'Check-in confirmation', 'Seat purchase confirmation', 'Cancellation notice', 'Schedule change notice', 'Flash sale']) {
    const classification = classifyEmail({ from: 'airline@example.test', subject, body: 'Booking reference. Departure 12:30', flightCount: 2, metadataTypes: ['FlightReservation'] });
    assert.equal(canImportEmail(classification), false, subject);
    assert.equal(isBookingEmail(classification), false, subject);
  }
  assert.equal(canImportEmail({ kind: 'potential_booking', reason: 'review' }), false);
  assert.equal(isBookingEmail({ kind: 'potential_booking', reason: 'review' }), true);
  assert.equal(canImportEmail(undefined), false);
});

test('promotions with generic booking footer links stay excluded; attached confirmations do not', () => {
  const classify = (subject, body) => classifyEmail({ from: 'offers@wizzair.com', subject, body, flightCount: 0 });
  assert.equal(classify('Discover our new destinations', 'Book now. Manage your booking. Booking reference. Unsubscribe.').kind, 'promotion');
  assert.equal(classify('Special offer', 'Your booking confirmation is attached.').kind, 'booking_confirmation');
  assert.equal(classify('Hello', 'Here are your boarding passes for flight W61234.').kind, 'boarding_pass');
  assert.equal(classify('Your trip', 'Online check-in is now open.').kind, 'check_in');
  assert.equal(classify('Important message', 'There has been a change to your flight.').kind, 'schedule_change');
});

test('booking classifications permit cards; every exclusion remains diagnostic-only', () => {
  for (const kind of ['promotion', 'boarding_pass', 'check_in', 'ancillary', 'cancellation', 'schedule_change', 'other']) {
    assert.equal(isBookingEmail({ kind, reason: '' }), false);
    assert.equal(canImportEmail({ kind, reason: '' }), false);
  }
  assert.equal(canImportEmail({ kind: 'booking_confirmation', reason: '' }), true);
});

test('structured metadata is taken from MIME body rather than the sender alone', () => {
  assert.deepEqual(emailMetadataTypes(payload('<div itemtype="https://schema.org/BoardingPass"></div>', 'text/html')), ['BoardingPass']);
  assert.deepEqual(emailMetadataTypes(payload('<script type="application/ld+json">{"@type":["Thing","BoardingPass"]}</script>', 'text/html')), ['BoardingPass']);
});

test('Aegean raw-template variations do not depend on the exact English operator phrase', () => {
  const html = fixture('aegean-real-layout.html').replaceAll('Operated by Aegean Airlines', 'operated by AEGEAN').replaceAll('A3601', 'A3\u200b 601');
  const flights = extractFlightBookings(payload(html, 'text/html'), { from: 'notice@aegeanair.com' });
  assert.equal(flights.length, 2); assert.equal(flights[0].flightNumber, 'A3601');
  assert.equal(flights[0].departureLocalTime, '21:15');
  const bodyOnly = html.replaceAll('operated by AEGEAN', 'operated by partner');
  assert.equal(extractFlightBookings(payload(bodyOnly, 'text/plain'), { from: 'notice@aegeanair.com' }).length, 2);
});

test('Aegean itinerary export preserves city, standalone IATA and split dates while omitting private sections', () => {
  const html = '<p>Passenger: Jane Example</p><p>Booking reference: SECRET123</p><p>Payment: EUR 499</p>' +
    '<table><tr><td><span>21:15</span></td><td><span>Vienna (VIE)</span><span> 12 May </span><span>2028</span></td></tr><tr><td>A3 601, operated by AEGEAN</td></tr><tr><td>23:45</td><td>Athens (ATH) 13 May 2028</td></tr></table>';
  const diagnostic = createDiagnosticFixture(payload(html, 'text/html'), 'aegean', ['Jane Example', 'SECRET123'], { itineraryOnly: true });
  for (const field of ['Vienna', 'VIE', 'Athens', 'ATH', '12 May', '2028', '21:15', '23:45']) assert.equal(diagnostic.reviewText.includes(field), true);
  for (const secret of ['Jane', 'Example', 'SECRET123', '499']) assert.equal(JSON.stringify(diagnostic).includes(secret), false);
  assert.equal(diagnostic.itineraryTables, 1);
  const [flight] = extractFlightBookings(diagnosticPayload(diagnostic.payload));
  assert.equal(flight.departureAirport, 'VIE'); assert.equal(flight.arrivalAirport, 'ATH');
  assert.equal(flight.departureTime, '2028-05-12T21:15'); assert.equal(flight.arrivalTime, '2028-05-13T23:45');
});

test('diagnostic text removes personal identifiers and preserves explicit itinerary fields', () => {
  const text = redactDiagnosticText('Wizz Air\nPassenger: Jane Example\nEmail: jane@example.test\nBooking reference: A31234\nPhone: +44 1234567890\nFlight: W6 1234\nFrom: BUD\nTo: LTN\nDeparture: 2027-05-12 10:30\nhttps://example.test/?token=secretvalue');
  for (const privateValue of ['Jane', 'Example', 'jane@example.test', 'A31234', '1234567890', 'secretvalue', 'https://example.test']) assert.equal(text.includes(privateValue), false);
  for (const field of ['W6 1234', 'BUD', 'LTN', '2027-05-12', '10:30']) assert.equal(text.includes(field), true);
});

test('personal fields redact even values that resemble itinerary dates or common travel words', () => {
  const text = redactDiagnosticText('Passenger name: May\nDate of birth: 2020-01-02\nPassport number: A3601\nDeparture: 2027-05-12 10:30');
  for (const privateValue of ['May', '2020-01-02', 'A3601']) assert.equal(text.includes(privateValue), false);
  assert.equal(text.includes('2027-05-12'), true);
});

test('HTML references spanning cells are redacted even when they look like flight numbers', () => {
  const html = redactDiagnosticHtml('<table><tr><td>Booking reference:</td><td><b>FR1234</b></td></tr></table><span itemprop="iataCode">ATH</span><span itemprop="flightNumber">601</span>');
  assert.equal(html.includes('FR1234'), false);
  assert.equal(html.includes('>ATH<'), true); assert.equal(html.includes('>601<'), true);
});

test('HTML diagnostic retains tables and microdata but strips active content and personal data', () => {
  const html = redactDiagnosticHtml(`<html><head><style>.Jane{color:red}</style></head><body><!--Jane--><table id="Jane" style="background:url(secret)" onclick="secret()"><tr><td>Flight: A3 601</td><td>(ATH)</td></tr><tr><td itemprop="reservationNumber">FR1234</td></tr></table><a href="https://example.test/token">Jane Example</a><img src="https://example.test/tracker" alt="Jane"><script>alert('Jane')</script><div itemscope itemtype="https://schema.org/Person"><span itemprop="name">May Example</span></div><meta itemprop="iataCode" content="ATH"><meta itemprop="flightNumber" content="601"></body></html>`);
  for (const privateValue of ['Jane', 'May', 'Example', 'FR1234', 'secret', 'example.test', 'onclick', '<!--']) assert.equal(html.includes(privateValue), false);
  for (const field of ['<table>', '<tr>', '<td>', 'A3 601', '(ATH)', 'content="ATH"', 'content="601"']) assert.equal(html.includes(field), true);
});

test('readable diagnostic MIME fixture excludes headers, IDs and attachment data and replays in parser', () => {
  const fixture = createDiagnosticFixture({ headers: [{ name: 'To', value: 'jane@example.test' }], filename: 'Jane.pdf', parts: [payload('Aegean Airlines\nFlight: A3 601\nFrom: LHR\nTo: ATH\nDeparture: 2027-06-15 12:15\nPassenger: May Example'), { mimeType: 'application/pdf', filename: 'Jane.pdf', body: { attachmentId: 'private-token', data: 'private-data' } }] }, 'aegean', ['May Example']);
  const json = JSON.stringify(fixture);
  for (const privateValue of ['jane@example.test', 'Jane.pdf', 'private-token', 'private-data', 'May', 'Example']) assert.equal(json.includes(privateValue), false);
  assert.equal(fixture.payload.parts[0].text.includes('A3 601'), true);
  const [flight] = extractFlightBookings(diagnosticPayload(fixture.payload));
  assert.equal(flight.flightNumber, 'A3601'); assert.equal(flight.departureAirport, 'LHR');
});

test('JSON-LD export removes Person, references and tokens while retaining flight metadata', () => {
  const html = `<script type="application/ld+json">${JSON.stringify({ '@type': 'FlightReservation', reservationNumber: 'SECRET123', underName: { '@type': 'Person', name: 'Jane Example' }, url: 'https://example.test/token', reservationFor: { '@type': 'Flight', flightNumber: '601', departureAirport: { iataCode: 'ATH' }, departureTime: '2027-06-15T12:15:00+03:00' } })}</script>`;
  const sanitized = redactDiagnosticHtml(html);
  for (const privateValue of ['SECRET123', 'Jane', 'Example', 'example.test', 'underName']) assert.equal(sanitized.includes(privateValue), false);
  for (const field of ['601', 'ATH', '2027-06-15T12:15:00+03:00']) assert.equal(sanitized.includes(field), true);
});

test('marketing requires an obvious promotional subject; booking and cancellation signals win', () => {
  assert.equal(isObviousMarketing('Flash sale: save 20%', 'Explore our destinations', false), true);
  assert.equal(isObviousMarketing('Exclusive offers', 'Your booking confirmation is attached', false), false);
  assert.equal(isObviousMarketing('Your booking confirmation - special offer', 'Unsubscribe', false), false);
  assert.equal(isObviousMarketing('Your flight has been cancelled', 'Special offers', false), false);
  assert.equal(isObviousMarketing('Itinerary', 'Unsubscribe from offers', false), false);
  assert.equal(isObviousMarketing('Flash sale', 'Explore destinations', true), false);
  assert.equal(isObviousMarketing('Aegean update', 'Unknown message format', false), false);
});
test('Ryanair microdata in HTML fragment preserves all fields', () => {
  const [flight] = extractFlightBookings(payload(fixture('ryanair.html'), 'text/html'));
  assert.equal(flight.airline, 'Ryanair'); assert.equal(flight.flightNumber, 'FR1234');
  assert.equal(flight.departureAirport, 'BGY'); assert.equal(flight.arrivalAirport, 'DUB');
  assert.equal(flight.reservationNumber, 'RY1234'); assert.equal(flight.departureTime, '2027-01-15T09:30:00+01:00');
  assert.equal(flight.arrivalTime, '2027-01-15T11:00:00Z');
});
test('Wizz labelled return itinerary has separate segments', () => {
  const flights = extractFlightBookings(payload(fixture('wizz.txt')));
  assert.equal(flights.length, 2); assert.equal(flights[0].departureAirport, 'BUD');
  assert.equal(flights[1].departureAirport, 'LTN'); assert.equal(flights[1].flightNumber, 'W61235');
  assert.equal(flights[0].reservationNumber, 'ABC123');
});
test('Aegean preserves explicit timezone offsets', () => {
  const [flight] = extractFlightBookings(payload(fixture('aegean.txt')));
  assert.equal(flight.airline, 'Aegean Airlines'); assert.equal(flight.departureAirport, 'LHR');
  assert.equal(flight.arrivalAirport, 'ATH'); assert.equal(flight.arrivalTime, '2027-06-15T17:50+03:00');
});
test('does not invent dates or airports from ambiguous data', () => {
  const [flight] = extractFlightBookings(payload('Wizz Air\nFlight: W6 1234\nDeparture: 12/05/27 10:30\nArrival: 12:00'));
  assert.equal(flight.departureTime, null); assert.equal(flight.arrivalTime, null); assert.equal(flight.departureAirport, null);
  assert.equal(extractFlightBookings(payload('Wizz Air summer sale')).length, 0);
});
test('rejects impossible dates and marks cancellation notices', () => {
  const [flight] = extractFlightBookings(payload('Aegean\nFlight: A3 123\nDeparture: 2027-02-31 10:30\nYour flight has been cancelled'));
  assert.equal(flight.departureTime, null); assert.equal(flight.cancelled, true);
  assert.equal(isCancellation('Cancellation policy: non-refundable'), false);
});
test('multipart alternatives deduplicate and stable keys span messages', () => {
  const part = payload(fixture('ryanair.html'), 'text/html');
  const flights = extractFlightBookings({ parts: [part, part] });
  assert.equal(flights.length, 1);
  assert.equal(bookingIdentity('first', flights[0]), bookingIdentity('second', flights[0]));
});
test('JSON-LD graph recognizes Aegean and structured cancellation', () => {
  const html = `<script type="application/ld+json">${JSON.stringify({ '@graph': [{ '@type': 'FlightReservation', reservationNumber: 'ABC123', reservationStatus: 'https://schema.org/ReservationCancelled', reservationFor: { '@type': 'Flight', flightNumber: 'A3601', airline: { name: 'Aegean Airlines' }, departureAirport: { iataCode: 'LHR' }, arrivalAirport: { iataCode: 'ATH' }, departureTime: '2027-06-15T12:15:00+01:00' } }] })}</script>`;
  const [flight] = extractFlightBookings(payload(html, 'text/html'));
  assert.equal(flight.flightNumber, 'A3601'); assert.equal(flight.cancelled, true);
  assert.equal(flight.arrivalTime, null);
});

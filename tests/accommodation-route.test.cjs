/* eslint-disable @typescript-eslint/no-require-imports -- Isolated route test with synthetic auth/database adapters. */
const ts = require('typescript'), fs = require('node:fs'), vm = require('node:vm');
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText, filename);
const { test } = require('node:test'), assert = require('node:assert/strict');
const { emptyAccommodation } = require('../lib/accommodation.ts');
const tripId = '11111111-1111-4111-8111-111111111111', bookingId = '22222222-2222-4222-8222-222222222222', foreignId = '33333333-3333-4333-8333-333333333333';
function harness() {
  const state = { writes: [], queries: [], jwt: null };
  const db = { from(table) {
    const query = { table, filters: {}, operation: 'select' }; state.queries.push(query);
    const builder = {
      select() { return builder; }, eq(column, value) { query.filters[column] = value; return builder; },
      insert(value) { query.operation = 'insert'; query.value = value; return builder; }, update(value) { query.operation = 'update'; query.value = value; return builder; },
      async maybeSingle() { const owned = query.filters.user_id === 'synthetic-user' && query.filters.id === (table === 'trips' ? tripId : bookingId); return { data: owned ? { id: query.filters.id, notes: 'Old notes\nGMAIL_IMPORT_V1 {"messageId":"abcdef","sourceIds":["synthetic-source"]}' } : null, error: null }; },
      async single() { state.writes.push(query); return { data: { id: bookingId, ...query.value }, error: null }; },
    }; return builder;
  } };
  const route = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(`${__dirname}/../app/api/bookings/accommodation/route.ts`, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const dependencies = name => {
    if (name === 'server-only') return {};
    if (name === '@supabase/supabase-js') return { createClient: (_url, _key, options) => { state.jwt = options.global.headers.Authorization; return db; } };
    if (name.endsWith('/supabase-server')) return { getAuthenticatedUser: async token => token === 'synthetic-session' ? { id: 'synthetic-user' } : null };
    if (name.endsWith('/booking-notes')) return require('../lib/booking-notes.ts');
    if (name.endsWith('/accommodation')) return require('../lib/accommodation.ts');
    throw new Error('Unexpected dependency');
  };
  vm.runInNewContext('(function(require,module,exports,process,Response){' + code + '\n})', {})(dependencies, route, route.exports, { env: { NEXT_PUBLIC_SUPABASE_URL: 'https://example.invalid', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'synthetic-public-key' } }, Response);
  const request = (method, body, token = 'synthetic-session') => route.exports[method](new Request('http://localhost/api/bookings/accommodation', { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
  return { state, request };
}
const draft = () => ({ ...emptyAccommodation(), propertyName: 'Synthetic hotel', checkInDate: '2028-03-25', checkOutDate: '2028-03-28' });
test('manual accommodation creation validates session, fields, status and trip ownership before writes', async () => {
  for (const [body, token, status] of [[{ tripId, accommodation: draft(), status: 'confirmed' }, 'invalid', 401], [{ tripId, accommodation: { ...draft(), checkInDate: '' }, status: 'confirmed' }, 'synthetic-session', 400], [{ tripId, accommodation: draft(), status: 'arbitrary' }, 'synthetic-session', 400], [{ tripId: foreignId, accommodation: draft(), status: 'confirmed' }, 'synthetic-session', 400]]) {
    const { state, request } = harness(); const response = await request('POST', body, token); assert.equal(response.status, status); assert.equal(state.writes.length, 0);
  }
  const { state, request } = harness(); const response = await request('POST', { tripId, accommodation: draft(), status: 'confirmed', user_id: 'another-user', source_type: 'gmail' });
  assert.equal(response.status, 200); assert.equal(state.jwt, 'Bearer synthetic-session'); const row = state.writes[0].value;
  assert.equal(row.user_id, 'synthetic-user'); assert.equal(row.trip_id, tripId); assert.equal(row.source_type, 'manual'); assert.equal(row.start_at, null); assert.equal(row.accommodation_details.checkInDate, '2028-03-25');
});
test('accommodation editing enforces ownership and preserves Gmail source fields and manifest', async () => {
  const rejected = harness(); assert.equal((await rejected.request('PATCH', { id: foreignId, accommodation: draft() })).status, 404); assert.equal(rejected.state.writes.length, 0);
  const { state, request } = harness(); const response = await request('PATCH', { id: bookingId, accommodation: { ...draft(), notes: 'Updated optional note' }, status: 'cancelled', source_item_id: 'tampered', trip_id: foreignId });
  assert.equal(response.status, 200); const write = state.writes[0];
  assert.equal(write.filters.user_id, 'synthetic-user'); assert.equal(write.filters.id, bookingId); assert.equal(write.filters.booking_type, 'hotel');
  assert.equal(write.value.status, 'cancelled'); assert.ok(write.value.notes.includes('GMAIL_IMPORT_V1 {"messageId":"abcdef"')); assert.ok(write.value.notes.startsWith('Updated optional note'));
  for (const field of ['source_item_id', 'source_type', 'source_url', 'user_id', 'trip_id']) assert.equal(Object.hasOwn(write.value, field), false, field);
});

/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic server route adapters, no live database. */
const ts = require('typescript'), fs = require('node:fs'), vm = require('node:vm');
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText, filename);
const { test } = require('node:test'), assert = require('node:assert/strict');
const model = require('../lib/itinerary-booking.ts');
const value = () => ({ ...model.emptyItineraryBooking('activity'), name: 'Synthetic concert', date: '2028-01-14' });
const id = '11111111-1111-4111-8111-111111111111';
function harness({ owned = true, tripOwned = true } = {}) {
  const state = { writes: [], authorization: null };
  const database = { from(table) { const query = { filters: {}, table, values: null }; const builder = {
    select: () => builder, eq(key, value) { query.filters[key] = value; return builder; }, update(values) { query.values = values; return builder; },
    async maybeSingle() { return { data: table === 'trips' ? tripOwned ? { id } : null : owned ? { notes: model.writeItineraryBooking('\nGMAIL_IMPORT_V1 {"messageId":"abc1","sourceIds":["activity:synthetic"]}', value()), trip_id: id, booking_type: 'other' } : null, error: null }; },
    async single() { state.writes.push(query); return { data: { id, ...query.values }, error: null }; },
  }; return builder; } };
  const compiled = { exports: {} }, source = ts.transpileModule(fs.readFileSync(`${__dirname}/../app/api/bookings/details/route.ts`, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const dependency = name => {
    if (name === 'server-only') return {};
    if (name === '@supabase/supabase-js') return { createClient: (_url, _key, options) => { state.authorization = options.global.headers.Authorization; return database; } };
    if (name.endsWith('/supabase-server')) return { getAuthenticatedUser: async token => token === 'synthetic-session' ? { id: 'synthetic-user' } : null };
    if (name.endsWith('/itinerary-booking')) return model;
    throw new Error('Unexpected dependency');
  };
  vm.runInNewContext('(function(require,module,exports,process,Response){' + source + '\n})', {})(dependency, compiled, compiled.exports, { env: {} }, Response);
  const request = (body, token = 'synthetic-session') => compiled.exports.PATCH(new Request('http://localhost/api/bookings/details', { method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
  return { request, state };
}
const input = () => ({ id, kind: 'activity', details: value(), status: 'confirmed' });
test('new details editor validates authentication, booking ownership, trip ownership and required fields', async () => {
  const unauthorized = harness(); assert.equal((await unauthorized.request(input(), 'invalid')).status, 401); assert.equal(unauthorized.state.writes.length, 0);
  const foreignBooking = harness({ owned: false }); assert.equal((await foreignBooking.request(input())).status, 404); assert.equal(foreignBooking.state.writes.length, 0);
  const foreignTrip = harness({ tripOwned: false }); assert.equal((await foreignTrip.request(input())).status, 403); assert.equal(foreignTrip.state.writes.length, 0);
  const invalid = harness(); assert.equal((await invalid.request({ ...input(), details: { ...value(), date: '' } })).status, 400); assert.equal(invalid.state.writes.length, 0);
});
test('editing activity details preserves Gmail identity/provenance and uses the user JWT with ownership filters', async () => {
  const { request, state } = harness(); const response = await request({ ...input(), details: { ...value(), name: 'Reviewed concert', notes: 'Bring the printed ticket.' }, source_item_id: 'tampered', user_id: 'foreign-user', source_url: 'https://example.invalid' });
  assert.equal(response.status, 200); assert.equal(state.authorization, 'Bearer synthetic-session'); const write = state.writes[0]; assert.equal(write.filters.user_id, 'synthetic-user'); assert.equal(write.filters.id, id);
  assert.equal(model.readItineraryBooking(write.values.notes).name, 'Reviewed concert'); assert.ok(write.values.notes.includes('GMAIL_IMPORT_V1')); assert.equal(write.values.start_at, null);
  for (const key of ['user_id', 'trip_id', 'source_type', 'source_item_id', 'source_url']) assert.equal(Object.hasOwn(write.values, key), false, key);
});

/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic provider errors and isolated route adapters. */
const ts = require('typescript'), fs = require('node:fs'), vm = require('node:vm');
const { test } = require('node:test'), assert = require('node:assert/strict');
function compile(file, dependency, globals = {}) {
  const compiled = { exports: {} };
  const source = ts.transpileModule(fs.readFileSync(`${__dirname}/../${file}`, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  vm.runInNewContext('(function(require,module,exports){' + source + '\n})', globals)(dependency, compiled, compiled.exports);
  return compiled.exports;
}
function logger() {
  const entries = [];
  const api = compile('lib/gmail-safe-log.ts', () => { throw Error('Unexpected dependency'); }, { console: { error: (...args) => entries.push(args) } });
  return { ...api, entries };
}
const secret = 'SYNTHETIC-PRIVATE-MARKER';
const unsafeError = () => Object.assign(new Error(secret), {
  name: secret, stack: secret, code: secret, status: 401,
  config: { url: `https://example.invalid/?code=${secret}`, headers: { Cookie: secret, Authorization: secret }, data: { client_secret: secret, refresh_token: secret } },
  response: { status: 400, headers: { 'set-cookie': secret }, data: { error: 'invalid_grant', error_description: secret, access_token: secret, refresh_token: secret } },
  details: secret, hint: secret, cause: secret,
});
test('Gmail diagnostics retain only numeric HTTP status and allowlisted codes, never provider content', () => {
  const log = logger(); log.logGmailError('oauth_callback', unsafeError());
  assert.equal(JSON.stringify(log.entries), '[["Gmail operation failed",{"operation":"oauth_callback","status":401,"code":"invalid_grant"}]]');
  for (const error of [secret, null, { name: secret, message: secret, status: secret, code: secret }, { status: 999, code: '23505', details: secret }, { response: { status: 503, data: { error: secret } } }]) log.logGmailError('message_read', error);
  assert.ok(!JSON.stringify(log.entries).includes(secret));
  assert.deepEqual(JSON.parse(JSON.stringify(log.gmailErrorDiagnostic({ status: 999, code: '23505' }))), { code: '23505' });
});
test('logging does not invoke getters, toJSON, custom inspection or proxy accessors', () => {
  const log = logger(); const error = { toJSON() { throw Error('Must not serialize'); } };
  for (const key of ['status', 'response', 'code']) Object.defineProperty(error, key, { get() { throw Error('Must not read getter'); } });
  log.logGmailError('oauth_callback', error);
  log.logGmailError('oauth_callback', new Proxy({}, { getOwnPropertyDescriptor() { throw Error('Blocked'); } }));
  assert.equal(JSON.stringify(log.entries), '[["Gmail operation failed",{"operation":"oauth_callback"}],["Gmail operation failed",{"operation":"oauth_callback"}]]');
});
function routeHarness({ tokenError, pendingError, confirmError } = {}) {
  const log = logger(), deleted = [], writes = [];
  const pendingId = '11111111-1111-4111-8111-111111111111';
  const database = { from(table) { let action; const b = {
    select: () => b, eq: () => b, gt: () => b,
    insert(value) { action = 'insert'; writes.push({ table, value }); return b; },
    upsert(value) { action = 'upsert'; writes.push({ table, value }); return b; },
    delete() { action = 'delete'; return b; },
    async single() { return { data: { id: pendingId }, error: pendingError }; },
    async maybeSingle() { return { data: { id: pendingId, user_id: 'synthetic-user', google_email: 'user@example.com', encrypted_refresh_token: 'encrypted-synthetic' }, error: confirmError === 'pending_verify' ? unsafeError() : null }; },
    then(resolve, reject) { return Promise.resolve({ error: confirmError === (action === 'upsert' ? 'connection_save' : 'pending_delete') ? unsafeError() : null }).then(resolve, reject); },
  }; return b; } };
  const NextResponse = { json: (body, options) => Response.json(body, options), redirect(url) { const r = { status: 307, headers: new Headers({ Location: String(url) }), cookies: { delete: name => deleted.push(name) } }; return r; } };
  const dependency = name => {
    if (name === 'next/server') return { NextResponse };
    if (name === 'node:crypto') return require('node:crypto');
    if (name.endsWith('/gmail-safe-log')) return log;
    if (name.endsWith('/gmail-oauth-state')) return { verifyOAuthState: () => true };
    if (name.endsWith('/gmail-encryption')) return { encryptGmailToken: () => 'encrypted-synthetic' };
    if (name.endsWith('/supabase-admin')) return { supabaseAdmin: database };
    if (name.endsWith('/supabase-server')) return { getAuthenticatedUser: async () => ({ id: 'synthetic-user' }) };
    if (name === 'googleapis') return { google: { auth: { OAuth2: class { async getToken() { if (tokenError) throw tokenError; return { tokens: { refresh_token: secret } }; } setCredentials() {} } }, gmail: () => ({ users: { getProfile: async () => ({ data: { emailAddress: 'user@example.com' } }) } }) } };
    throw Error('Unexpected dependency');
  };
  const globals = { URL, Buffer, Response, console: { error() { throw Error('Unsafe route logging'); } }, process: { env: { GOOGLE_CLIENT_ID: secret, GOOGLE_CLIENT_SECRET: secret, GOOGLE_REDIRECT_URI: 'https://example.invalid/api/gmail/callback' } } };
  const callback = compile('app/api/gmail/callback/route.ts', dependency, globals);
  const confirm = compile('app/api/gmail/confirm/route.ts', dependency, globals);
  return { log, deleted, writes,
    callback: () => callback.GET({ url: 'https://example.invalid/api/gmail/callback?code=' + secret + '&state=synthetic-state', cookies: { get: name => ({ value: name === 'gmail_oauth_state' ? 'synthetic-state' : secret }) } }),
    confirm: () => confirm.POST(new Request('https://example.invalid/api/gmail/confirm', { method: 'POST', headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' }, body: JSON.stringify({ pendingId }) })),
  };
}
test('OAuth callback failure keeps its redirect and clears cookies without logging token exchange details', async () => {
  for (const mode of ['token', 'pending']) {
    const h = routeHarness(mode === 'token' ? { tokenError: unsafeError() } : { pendingError: unsafeError() });
    const response = await h.callback(); const location = new URL(response.headers.get('Location'));
    assert.equal(location.searchParams.get('gmail_error'), mode === 'token' ? 'token_exchange_failed' : 'pending_save_failed');
    assert.equal(h.deleted.length, 4); assert.equal(h.log.entries.length, 1);
    assert.ok(!JSON.stringify(h.log.entries).includes(secret)); assert.ok(!location.href.includes(secret));
  }
});
test('pending verification, connection save and cleanup errors are sanitized without changing responses', async () => {
  for (const operation of ['pending_verify', 'connection_save', 'pending_delete']) {
    const h = routeHarness({ confirmError: operation }); const response = await h.confirm();
    assert.equal(response.status, operation === 'pending_delete' ? 200 : 500);
    assert.equal(h.log.entries[0][1].operation, operation);
    assert.ok(!JSON.stringify(h.log.entries).includes(secret)); assert.ok(!(await response.text()).includes(secret));
  }
  const h = routeHarness(); const response = await h.callback(); assert.ok(response.headers.get('Location').includes('gmail_pending=')); assert.equal(h.log.entries.length, 0); assert.equal(h.writes[0].value.encrypted_refresh_token, 'encrypted-synthetic');
});

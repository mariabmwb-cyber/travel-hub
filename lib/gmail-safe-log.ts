/** Never serialize provider errors: they can contain credentials and request bodies. */
type GmailOperation = 'oauth_callback' | 'pending_save' | 'pending_verify' | 'connection_save' | 'pending_delete' | 'message_read';
const safeCodes = new Set([
  'invalid_grant', 'invalid_client', 'access_denied', 'unauthorized_client',
  'redirect_uri_mismatch', 'temporarily_unavailable', 'server_error',
  'ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND',
  '23505', '23503', '23502', '42501', '42P01', '42703',
  'PGRST116', 'PGRST204', 'PGRST301',
]);
function own(value: unknown, key: string): unknown {
  if (!value || typeof value !== 'object') return undefined;
  try { return Object.getOwnPropertyDescriptor(value, key)?.value; } catch { return undefined; }
}
export function gmailErrorDiagnostic(error: unknown): { status?: number; code?: string } {
  const response = own(error, 'response');
  const candidates = [own(error, 'status'), own(response, 'status')];
  const status = candidates.find(value => typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599) as number | undefined;
  const codes = [own(error, 'code'), own(own(response, 'data'), 'error')];
  const code = codes.find(value => typeof value === 'string' && safeCodes.has(value)) as string | undefined;
  return { ...(status !== undefined ? { status } : {}), ...(code ? { code } : {}) };
}
export function logGmailError(operation: GmailOperation, error: unknown): void {
  console.error('Gmail operation failed', { operation, ...gmailErrorDiagnostic(error) });
}

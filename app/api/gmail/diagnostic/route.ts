import "server-only";
import { google } from "googleapis";
import { getAuthenticatedUser } from "../../../../lib/supabase-server";
import { supabaseAdmin } from "../../../../lib/supabase-admin";
import { decryptGmailToken } from "../../../../lib/gmail-encryption";
import { createDiagnosticFixture, diagnosticPayload } from "../../../../lib/gmail-diagnostic";
import { extractFlightBookings } from "../../../../lib/flight-booking-parser";

const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

export async function POST(request: Request) {
  // Diagnostics are deliberately unavailable in production or remote previews.
  if (process.env.NODE_ENV !== 'development' || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(request.url).hostname)) {
    return Response.json({ error: 'Diagnostics are available only on the local development server.' }, { status: 404, headers });
  }
  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) return Response.json({ error: 'Authentication required' }, { status: 401, headers });
  const user = await getAuthenticatedUser(authorization.slice(7));
  if (!user) return Response.json({ error: 'Invalid session' }, { status: 401, headers });
  let body: { messageId?: unknown; personalValues?: unknown };
  try { body = await request.json(); } catch { return Response.json({ error: 'Invalid request' }, { status: 400, headers }); }
  if (!body || typeof body.messageId !== 'string' || !/^[a-f0-9]{1,64}$/i.test(body.messageId) ||
      !Array.isArray(body.personalValues) || body.personalValues.length > 100 || body.personalValues.some(value => typeof value !== 'string' || value.length > 200)) {
    return Response.json({ error: 'Invalid diagnostic request' }, { status: 400, headers });
  }
  try {
    const { data: connection, error } = await supabaseAdmin.from('gmail_connections').select('encrypted_refresh_token').eq('user_id', user.id).single();
    if (error || !connection?.encrypted_refresh_token) return Response.json({ error: 'Gmail is not connected' }, { status: 404, headers });
    const auth = new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET, process.env.GOOGLE_REDIRECT_URI);
    auth.setCredentials({ refresh_token: decryptGmailToken(connection.encrypted_refresh_token) });
    const gmail = google.gmail({ version: 'v1', auth });
    const { data: message } = await gmail.users.messages.get({ userId: 'me', id: body.messageId, format: 'full', fields: 'payload' });
    const sender = message.payload?.headers?.find(header => header.name?.toLowerCase() === 'from')?.value ?? '';
    const address = sender.match(/<([^<>]+)>/)?.[1] ?? sender.trim();
    const airline = /^[^\s@]+@(?:[a-z0-9-]+\.)*wizzair\.(?:com|hu)$/i.test(address) ? 'wizz'
      : /^[^\s@]+@(?:[a-z0-9-]+\.)*aegeanair\.(?:com|gr)$/i.test(address) ? 'aegean' : null;
    if (!airline) return Response.json({ error: 'Only Wizz Air and Aegean sender domains can be exported.' }, { status: 400, headers });
    const fixture = createDiagnosticFixture(message.payload, airline, body.personalValues as string[], { itineraryOnly: true });
    const context = { from: airline };
    const original = extractFlightBookings(message.payload, context);
    const sanitized = extractFlightBookings(diagnosticPayload(fixture.payload), context);
    const complete = (flights: typeof original) => flights.filter(flight => flight.departureTime && flight.arrivalTime && flight.departureAirport && flight.arrivalAirport).length;
    // Counts only: compare parser success before/after redaction without exposing bodies.
    return Response.json({ ...fixture, parserAssessment: { originalSegments: original.length, exportedSegments: sanitized.length, originalComplete: complete(original), exportedComplete: complete(sanitized) } }, { headers });
  } catch {
    // Never log message bodies, API errors, identifiers or credentials.
    return Response.json({ error: 'Unable to prepare diagnostic fixture.' }, { status: 500, headers });
  }
}

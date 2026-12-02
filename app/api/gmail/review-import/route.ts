import 'server-only';
import { google } from 'googleapis';
import { createClient } from '@supabase/supabase-js';
import { getAuthenticatedUser } from '../../../../lib/supabase-server';
import { supabaseAdmin } from '../../../../lib/supabase-admin';
import { decryptGmailToken } from '../../../../lib/gmail-encryption';
import { gmailMessageAssistance } from '../../../../lib/gmail-message-assistance';
import { validateItineraryBooking } from '../../../../lib/itinerary-booking';
import { importReviewedItinerary } from '../../../../lib/itinerary-import';
import { validateAccommodation } from '../../../../lib/accommodation';
import { importReviewedAccommodation } from '../../../../lib/accommodation-import';
import { BookingReviewError, importReviewedBooking, validateReviewSegments, type ReviewRepository } from '../../../../lib/gmail-booking-review';

const headers = { 'Cache-Control': 'private, no-store' };
export async function POST(request: Request) {
  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) return Response.json({ error: 'Authentication required' }, { status: 401, headers });
  const user = await getAuthenticatedUser(authorization.slice(7));
  if (!user) return Response.json({ error: 'Invalid session' }, { status: 401, headers });
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return Response.json({ error: 'Invalid request' }, { status: 400, headers }); }
  if (!body || typeof body.messageId !== 'string' || !/^[a-f0-9]{1,64}$/i.test(body.messageId) || typeof body.tripId !== 'string' || !/^[a-f0-9-]{36}$/i.test(body.tripId) || (!['accommodation', 'activity', 'ground'].includes(String(body.bookingType)) && (!Array.isArray(body.segments) || body.segments.length > 20)) || body.confirmed !== true) {
    return Response.json({ error: 'Choose a trip, review the segments and confirm the import.' }, { status: 400, headers });
  }
  const genericKind = body.bookingType === 'activity' || body.bookingType === 'ground' ? body.bookingType : null;
  const validation = genericKind ? validateItineraryBooking(body.details, genericKind) : body.bookingType === 'accommodation' ? validateAccommodation(body.accommodation) : validateReviewSegments(body.segments);
  if (validation.errors.length) return Response.json({ error: validation.errors.join(' ') }, { status: 400, headers });
  try {
    const { data: connection, error } = await supabaseAdmin.from('gmail_connections').select('encrypted_refresh_token').eq('user_id', user.id).single();
    if (error || !connection?.encrypted_refresh_token) return Response.json({ error: 'Gmail is not connected' }, { status: 404, headers });
    const auth = new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET, process.env.GOOGLE_REDIRECT_URI);
    auth.setCredentials({ refresh_token: decryptGmailToken(connection.encrypted_refresh_token) });
    const gmail = google.gmail({ version: 'v1', auth });
    // Re-read the user's actual Gmail source. Client-supplied classification,
    // cancellation flags, thread IDs, source URLs and user IDs are never trusted.
    const { data: message } = await gmail.users.messages.get({ userId: 'me', id: body.messageId, format: 'full', fields: 'id,threadId,payload' });
    const header = (name: string) => message.payload?.headers?.find(value => value.name?.toLowerCase() === name.toLowerCase())?.value ?? '';
    const { flights, classification, cancelled } = gmailMessageAssistance(message.payload, { from: header('From'), subject: header('Subject') });
    // Use the user's JWT for booking writes: existing Supabase RLS still applies.
    const database = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
    const repository: ReviewRepository = {
      ownsTrip: async tripId => {
        const { data, error } = await database.from('trips').select('id').eq('id', tripId).eq('user_id', user.id).maybeSingle();
        if (error) throw new BookingReviewError('Could not verify trip ownership.');
        return !!data;
      },
      existing: async keys => {
        const { data, error } = await database.from('bookings').select('source_item_id').eq('user_id', user.id).eq('source_type', 'gmail').in('source_item_id', keys);
        if (error) throw new BookingReviewError('Could not check existing bookings.');
        return (data ?? []).map(row => row.source_item_id as string);
      },
      forMessage: async () => {
        const columns = 'booking_type,source_item_id,source_url,notes,start_at,end_at,departure_location,arrival_location,provider,trip_id';
        const base = () => database.from('bookings').select(columns).eq('user_id', user.id).eq('source_type', 'gmail');
        const [linked, legacy] = await Promise.all([
          base().in('source_url', [`https://mail.google.com/mail/u/0/#all/${message.threadId || body.messageId}`, `https://mail.google.com/mail/u/0/#all/${body.messageId}`]),
          base().like('source_item_id', `${body.messageId}:%`),
        ]);
        if (linked.error || legacy.error) throw new BookingReviewError('Could not check existing bookings.');
        return [...new Map([...(linked.data ?? []), ...(legacy.data ?? [])].map(row => [row.source_item_id, row])).values()];
      },
      insert: async rows => {
        const { error } = await database.from('bookings').insert(rows);
        return error;
      },
    };
    const common = { userId: user.id, messageId: body.messageId, threadId: message.threadId, tripId: body.tripId, confirmed: true };
    const result = genericKind
      ? await importReviewedItinerary(repository, { ...common, kind: genericKind, details: body.details }, { classification, cancelled })
      : body.bookingType === 'accommodation'
      ? await importReviewedAccommodation(repository, { ...common, accommodation: body.accommodation }, { classification, cancelled, selectedEmail: body.selectedEmail === true })
      : await importReviewedBooking(repository, { ...common, segments: body.segments }, { classification, flights, cancelled, selectedEmail: body.selectedEmail === true });
    return Response.json(result, { headers });
  } catch (error) {
    // Only application-owned messages are returned; Gmail/API errors can contain
    // request details and are deliberately not logged or exposed.
    return Response.json({ error: error instanceof BookingReviewError ? error.message : 'Unable to import reviewed booking. Please try again.' }, { status: error instanceof BookingReviewError ? 400 : 500, headers });
  }
}

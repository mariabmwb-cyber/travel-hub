import 'server-only';
import { mergeBookingNotes } from '../../../../lib/booking-notes';
import { createClient } from '@supabase/supabase-js';
import { getAuthenticatedUser } from '../../../../lib/supabase-server';
import { accommodationDetails, validateAccommodation } from '../../../../lib/accommodation';

async function save(request: Request, create: boolean) {
  const authorization = request.headers.get('authorization');
  const headers = { 'Cache-Control': 'private, no-store' };
  if (!authorization?.startsWith('Bearer ')) return Response.json({ error: 'Authentication required.' }, { status: 401, headers });
  const user = await getAuthenticatedUser(authorization.slice(7));
  if (!user) return Response.json({ error: 'Invalid session.' }, { status: 401, headers });
  let body;
  try { body = await request.json(); } catch { return Response.json({ error: 'Invalid request.' }, { status: 400, headers }); }
  const identifier = create ? body?.tripId : body?.id;
  if (typeof identifier !== 'string' || !/^[a-f0-9-]{36}$/i.test(identifier)) return Response.json({ error: 'Invalid booking or trip.' }, { status: 400, headers });
  const { value, errors } = validateAccommodation(body.accommodation);
  if (errors.length) return Response.json({ error: errors.join(' ') }, { status: 400, headers });
  if (body.status !== undefined && !['planned', 'confirmed', 'cancelled', 'completed'].includes(body.status)) return Response.json({ error: 'Invalid booking status.' }, { status: 400, headers });
  const database = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
  const fields = { title: value.propertyName, provider: value.provider || null, confirmation_number: value.confirmationNumber || null, location: value.address || value.city || null, price: value.totalPrice ? Number(value.totalPrice) : null, currency: value.currency || null, start_at: null, end_at: null, accommodation_details: accommodationDetails(value), updated_at: new Date().toISOString() };
  const failure = (code: string) => Response.json({ error: code === 'PGRST204' || code === '42703' ? 'Accommodation migration 202611260001_accommodation_details.sql requires approval and application first.' : 'Unable to save accommodation.' }, { status: 400, headers });
  if (create) {
    const { data: trip, error: tripError } = await database.from('trips').select('id').eq('id', identifier).eq('user_id', user.id).maybeSingle();
    if (tripError || !trip) return Response.json({ error: 'Choose an existing trip belonging to your account.' }, { status: 400, headers });
    if (!['planned', 'confirmed', 'cancelled', 'completed'].includes(body.status)) return Response.json({ error: 'Invalid booking status.' }, { status: 400, headers });
    const { data, error } = await database.from('bookings').insert({ ...fields, user_id: user.id, trip_id: identifier, booking_type: 'hotel', status: body.status, notes: value.notes || null, source_type: 'manual' }).select('*').single();
    return error ? failure(error.code) : Response.json({ booking: data }, { headers });
  }
  // Preserve status, trip, Gmail source identity and manifest. Never rewrite imported identities on edits.
  const { data: current, error: readError } = await database.from('bookings').select('notes').eq('id', body.id).eq('user_id', user.id).eq('booking_type', 'hotel').maybeSingle();
  if (readError || !current) return Response.json({ error: 'Accommodation booking not found.' }, { status: 404, headers });
  const { data, error } = await database.from('bookings').update({ ...fields, ...(body.status ? { status: body.status } : {}), notes: mergeBookingNotes(current.notes, value.notes) }).eq('id', body.id).eq('user_id', user.id).eq('booking_type', 'hotel').select('*').single();
  if (error) return failure(error.code);
  return Response.json({ booking: data }, { headers });
}
export const PATCH = (request: Request) => save(request, false);
export const POST = (request: Request) => save(request, true);

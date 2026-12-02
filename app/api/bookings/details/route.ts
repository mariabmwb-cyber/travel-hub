import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { getAuthenticatedUser } from '../../../../lib/supabase-server';
import { readItineraryBooking, validateItineraryBooking, itineraryBookingFields, writeItineraryBooking } from '../../../../lib/itinerary-booking';

export async function PATCH(request: Request) {
  const headers = { 'Cache-Control': 'private, no-store' }, authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) return Response.json({ error: 'Authentication required.' }, { status: 401, headers });
  const user = await getAuthenticatedUser(authorization.slice(7));
  if (!user) return Response.json({ error: 'Invalid session.' }, { status: 401, headers });
  let body;
  try { body = await request.json(); } catch { return Response.json({ error: 'Invalid request.' }, { status: 400, headers }); }
  if (!body || typeof body.id !== 'string' || !/^[a-f0-9-]{36}$/i.test(body.id) || !['activity', 'ground'].includes(body.kind) || !['planned', 'confirmed', 'cancelled', 'completed'].includes(body.status)) return Response.json({ error: 'Invalid booking.' }, { status: 400, headers });
  const validated = validateItineraryBooking(body.details, body.kind);
  if (validated.errors.length) return Response.json({ error: validated.errors.join(' ') }, { status: 400, headers });
  const database = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: current, error: readError } = await database.from('bookings').select('notes,trip_id,booking_type').eq('id', body.id).eq('user_id', user.id).maybeSingle();
  if (readError || !current || readItineraryBooking(current.notes)?.kind !== body.kind) return Response.json({ error: 'Booking not found.' }, { status: 404, headers });
  const { data: trip, error: tripError } = await database.from('trips').select('id').eq('id', current.trip_id).eq('user_id', user.id).maybeSingle();
  if (tripError || !trip) return Response.json({ error: 'Trip ownership could not be verified.' }, { status: 403, headers });
  const { data, error } = await database.from('bookings').update({ ...itineraryBookingFields(validated.value), status: body.status, notes: writeItineraryBooking(current.notes, validated.value), updated_at: new Date().toISOString() }).eq('id', body.id).eq('user_id', user.id).select('*').single();
  if (error) return Response.json({ error: 'Unable to save booking.' }, { status: 400, headers });
  return Response.json({ booking: data }, { headers });
}

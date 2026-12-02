import { supabase } from './supabase';
import type { PersistedGmailBooking } from './gmail-import-status';

export async function readGmailBookings(userId: string): Promise<PersistedGmailBooking[]> {
  const rows: PersistedGmailBooking[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase.from('bookings')
      .select('booking_type,source_item_id,source_url,notes,start_at,end_at,departure_location,arrival_location,provider,trip_id')
      .eq('user_id', userId).eq('source_type', 'gmail').order('id').range(offset, offset + 499);
    if (error) throw new Error('Could not check imported bookings. Please search again.');
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < 500) return rows;
  }
}

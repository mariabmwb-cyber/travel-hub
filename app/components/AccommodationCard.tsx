import { accommodationNights, legacyHotelDate, type AccommodationDetails } from '../../lib/accommodation';
export default function AccommodationCard({ booking, onEdit, onDelete }: { booking: { title: string; provider: string | null; status: string; location: string | null; price: number | null; currency: string | null; source_url: string | null; accommodation_details?: AccommodationDetails | null; start_at: string | null; end_at: string | null }; onEdit: () => void; onDelete: () => void }) {
  const details = booking.accommodation_details;
  return <div className="rounded-xl bg-gray-50 p-3 text-sm space-y-1 break-words"><p className="font-semibold">{booking.title}</p><p className="text-gray-600">{booking.provider} · {booking.status}</p>
    <p>{details?.checkInDate || legacyHotelDate(booking.start_at) || 'Check-in unspecified'} {details?.checkInTime} — {details?.checkOutDate || legacyHotelDate(booking.end_at) || 'Check-out unspecified'} {details?.checkOutTime}</p>
    {details && <p>{accommodationNights(details.checkInDate, details.checkOutDate)} nights · {details.city}</p>}
    <p>{details?.address || booking.location}</p>{booking.price !== null && <p>Total: {booking.price} {booking.currency}</p>}
    {details?.freeCancellationDeadline && <p>Free cancellation until {details.freeCancellationDeadline.replace('T', ' ')} (as stated by property)</p>}{details?.cancellationTerms && <p>{details.cancellationTerms}</p>}
    <div className="flex flex-wrap gap-3 pt-2">{booking.source_url && <a href={booking.source_url} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline">Original confirmation</a>}<button type="button" onClick={onEdit} className="underline">Edit</button><button type="button" onClick={onDelete} className="text-red-700 underline">Delete</button></div>
  </div>;
}

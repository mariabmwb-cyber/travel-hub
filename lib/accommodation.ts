/** Hotel dates are calendar dates, never instants in the browser's timezone. */
export type AccommodationDraft = {
  propertyName: string; city: string; address: string; checkInDate: string; checkOutDate: string;
  checkInTime: string; checkOutTime: string; confirmationNumber: string; totalPrice: string;
  currency: string; cancellationTerms: string; freeCancellationDeadline: string; provider: string; notes: string;
};
export type AccommodationDetails = Pick<AccommodationDraft, 'city' | 'address' | 'checkInDate' | 'checkOutDate' | 'checkInTime' | 'checkOutTime' | 'cancellationTerms' | 'freeCancellationDeadline'>;
export const emptyAccommodation = (): AccommodationDraft => ({ propertyName: '', city: '', address: '', checkInDate: '', checkOutDate: '', checkInTime: '', checkOutTime: '', confirmationNumber: '', totalPrice: '', currency: '', cancellationTerms: '', freeCancellationDeadline: '', provider: '', notes: '' });
export function calendarDate(value: string): boolean {
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export function accommodationNights(checkIn: string, checkOut: string): number {
  return calendarDate(checkIn) && calendarDate(checkOut) ? Math.round((Date.parse(`${checkOut}T12:00Z`) - Date.parse(`${checkIn}T12:00Z`)) / 86400000) : 0;
}
export function validateAccommodation(input: unknown): { value: AccommodationDraft; errors: string[] } {
  const value = emptyAccommodation(), errors: string[] = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { value, errors: ['Enter accommodation details.'] };
  for (const key of Object.keys(value) as (keyof AccommodationDraft)[]) {
    const raw = (input as Record<string, unknown>)[key];
    if (typeof raw !== 'string' || raw.length > (key === 'notes' || key === 'cancellationTerms' ? 2000 : 300)) errors.push(`Invalid ${key}.`);
    else value[key] = raw.trim();
  }
  if (!value.propertyName) errors.push('Property name is required.');
  if (!calendarDate(value.checkInDate)) errors.push('Enter a valid check-in date.');
  if (!calendarDate(value.checkOutDate)) errors.push('Enter a valid check-out date.');
  if (calendarDate(value.checkInDate) && calendarDate(value.checkOutDate) && accommodationNights(value.checkInDate, value.checkOutDate) <= 0) errors.push('Check-out must be after check-in.');
  for (const key of ['checkInTime', 'checkOutTime'] as const) if (value[key] && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value[key])) errors.push('Enter valid local hotel times or leave them empty.');
  if (value.totalPrice && (!/^\d+(?:\.\d{1,2})?$/.test(value.totalPrice) || !Number.isFinite(Number(value.totalPrice)) || Number(value.totalPrice) > 999999999)) errors.push('Enter a non-negative total price with at most two decimals.');
  value.currency = value.currency.toUpperCase();
  if (value.currency && !/^[A-Z]{3}$/.test(value.currency)) errors.push('Use a three-letter currency code.');
  if (value.totalPrice && !value.currency) errors.push('Currency is required when entering a total price.');
  if (value.freeCancellationDeadline && !/^20\d{2}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d)?$/.test(value.freeCancellationDeadline)) errors.push('Use a calendar date, optionally followed by T and the stated local deadline time.');
  if (value.freeCancellationDeadline && !calendarDate(value.freeCancellationDeadline.slice(0, 10))) errors.push('Enter a valid cancellation deadline date.');
  return { value, errors };
}
export function accommodationDetails(value: AccommodationDraft): AccommodationDetails {
  const { city, address, checkInDate, checkOutDate, checkInTime, checkOutTime, cancellationTerms, freeCancellationDeadline } = value;
  return { city, address, checkInDate, checkOutDate, checkInTime, checkOutTime, cancellationTerms, freeCancellationDeadline };
}
const normalized = (value: string) => encodeURIComponent(value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim());
export function accommodationIdentity(value: AccommodationDraft): string {
  // Property + dates also deduplicate platform and direct confirmations of one stay.
  return `accommodation:${normalized(value.propertyName)}:${value.checkInDate}:${value.checkOutDate}:${normalized(value.city)}`;
}
export function activeAccommodation(value: AccommodationDraft, today: string): boolean {
  return validateAccommodation(value).errors.length === 0 && value.checkOutDate >= today;
}
/** Preserve the pre-v0.3 browser-local display of historical timestamp-only rows. */
export function legacyHotelDate(timestamp: string | null): string {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  return Number.isFinite(date.getTime()) ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` : '';
}
export function accommodationDraftFromRow(row: { title: string; provider: string | null; confirmation_number: string | null; price: number | null; currency: string | null; location: string | null; notes: string | null; start_at: string | null; end_at: string | null; accommodation_details?: AccommodationDetails | null }): AccommodationDraft {
  return { ...emptyAccommodation(), ...row.accommodation_details, propertyName: row.title, provider: row.provider ?? '', confirmationNumber: row.confirmation_number ?? '',
    totalPrice: row.price != null ? String(row.price) : '', currency: row.currency ?? '', address: row.accommodation_details?.address || row.location || '',
    notes: (row.notes ?? '').split('\n').filter(line => !line.startsWith('GMAIL_IMPORT_V1 ')).join('\n'),
    checkInDate: row.accommodation_details?.checkInDate ?? legacyHotelDate(row.start_at), checkOutDate: row.accommodation_details?.checkOutDate ?? legacyHotelDate(row.end_at) };
}

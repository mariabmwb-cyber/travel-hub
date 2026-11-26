import { classifyEmail } from './gmail-classification';

export function isObviousMarketing(subject: string, text: string, hasFlights: boolean): boolean {
  if (hasFlights) return false;
  // Booking signals always win, including cancellations and check-in messages.
  return classifyEmail({ from: '', subject, body: text, flightCount: 0 }).kind === 'promotion';
}

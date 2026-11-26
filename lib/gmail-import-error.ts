type DatabaseError = { code: string; message: string };

// PostgREST includes PostgreSQL's constraint/index name in the message.
// Fail closed if the name is absent; other unique violations are import errors.
export function isGmailSourceDuplicate(error: DatabaseError): boolean {
  return error.code === "23505" &&
    /\bunique constraint "(?:bookings_gmail_source_unique|bookings_import_dedup)"(?:\s|$)/.test(error.message);
}

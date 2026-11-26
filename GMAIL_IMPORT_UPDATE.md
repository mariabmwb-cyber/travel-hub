# Gmail discovery and import

Partially recognized confirmations now have an expandable server-generated parsing
assessment and a Review & complete booking form. The form prefills safe itinerary
fields, supports adding/removing segments, and requires explicit confirmation plus
an existing trip. No diagnostic export is required. The form opens in a responsive
modal with a scrollable body and fixed footer. Closing edited fields or a changed
trip selection asks before discarding the draft; reloading also triggers the
browser's unsaved-change warning.

Imported status is loaded from persisted Gmail source IDs and original-message
links, including manually completed flights. New reviewed imports keep a small
completion manifest in the existing notes field; no schema change or historical
row rewrite is needed. Partial confirmations offer only unmatched segments.
Older rows without enough information show imported flights and an explicit
remaining-segments uncertainty instead of asserting completion or reoffering all
parsed flights. Standalone credits, refunds, vouchers, balance updates and payment
receipts stay in Other messages and diagnostics; genuine new itineraries remain
eligible. Run `npm run test:review-ui` for isolated Chromium checks at 1280px and
375px using synthetic data; set REVIEW_TEST_BROWSER if Chromium is not in a
standard Windows location. Generated browser assets/screenshots stay in .local/ui-check.

Reviewed imports re-read the original Gmail source and reject cancellations,
schedule notices and non-booking messages. All segments are validated before one
atomic insert into the existing bookings table using the user's JWT and RLS. The
trip must belong to that user. Known duplicate races are rechecked and existing
bookings are never reassigned or updated. Unknown airport zones or ambiguous local
times require an explicit airline-provided UTC offset; no missing values are guessed.
The parsing assessment excludes email bodies, passenger/contact/payment details
and booking references. Existing source references can still be retained privately
in booking storage for duplicate protection. No schema change is needed.

Search covers all receipt dates and includes Ryanair, Wizz Air and Aegean senders. Use Search older emails until all matching emails are searched. Each request reads one 50-message page to avoid downloading an entire mailbox unnecessarily. Message bodies are cached per user/account for five minutes, bounded to 500 messages per server process; nothing is written to disk.

Recognition retains Ryanair microdata and supports Schema.org JSON-LD and explicitly labelled English text itineraries. Missing fields remain unknown. Upcoming flights are determined by departure date. Unrecognized and undated messages can be inspected through their original Gmail links. PDF-only itineraries are not decoded.

Choose an existing trip and confirm each import manually. Ignore persists a candidate snapshot in Supabase. View ignored allows restoration after reload/search. Detected cancellations disable import; matching parsed cancellations also block earlier confirmations loaded in the same search. Unrecognized cancellation layouts require manual review.

Stable identity uses flight number, departure date, airports and booking reference, independent of message ID when these fields are present. Legacy source IDs remain recognized for the same email. Historical imports from other emails using old IDs may require manual deduplication. Original Gmail links remain attached.

Known explicit offsets are retained. For mapped airports, local clocks are converted
independently through IANA zones (including Spain mainland/Balearics, Canary Islands
and Greece), using date-specific DST rules. Unknown zones and DST gaps/overlaps
remain unresolved in timestamp columns, with original local times preserved in notes.
Flight timeline display and editing use the corresponding endpoint airport zone.
Existing bookings are not automatically rewritten or backfilled.

## Database setup

Apply supabase/migrations/202611160001_gmail_discovery.sql before using discovery. This creates an RLS-protected ignored-candidate table and a unique Gmail source index on bookings. Existing booking rows are untouched. If historical source IDs are duplicated, review those records before retrying; the migration fails rather than deleting data.

The repository contains no live schema or migration history. Verify the migration against your Supabase project. Existing bookings/trips RLS must restrict records and linked trip ownership to the signed-in user, as required by the existing client-side import architecture. The migration has not been applied to a live database.

Migration review: the owner has confirmed RLS on trips/bookings/gmail_connections,
ownership policies on trips/bookings, the source_type/source_item_id/user_id/trip_id
booking columns, and no existing duplicate Gmail source groups. Run
supabase/gmail-discovery-preflight.sql for one read-only JSON report covering
remaining column types/defaults, indexes, constraints, policies, name conflicts,
and pending OAuth storage. No-policy RLS on gmail_connections intentionally
denies browser access; authenticated server routes use the server-only privileged
client, scope reads by verified user ID, and encrypt refresh tokens at rest.
The connection upsert requires user_id to be the conflict key (normally its
primary key); inspect the live definition before changing this existing flow.

The migration is now transactional and replaces only its own ignore-table policy
on rerun. It verifies same-name index/table compatibility and fails rather than
silently accepting conflicting definitions. It does not repair other existing
policies, triggers, defaults or grants: preflight review is still required.
Index lock waits time out after five seconds. If an application fails inside
an explicit transaction, roll it back before retrying. No migration was executed.
Import error handling accepts only a 23505 naming bookings_gmail_source_unique
as an existing import; all other insert failures surface as errors.

## Verification and samples

Run npm test, npx tsc --noEmit and npm run lint. Fixtures are synthetic supported-format examples, not captured airline emails.

For reliable validation of real airline layouts, provide redacted MIME/HTML samples of:
- Wizz Air confirmation: one-way and return/multi-segment.
- Aegean confirmation: one-way and return/multi-segment.
- Cancellation notices from both airlines.
- Each non-English confirmation language used in your mailbox, plus a PDF-only example if relevant.

Preserve field labels, HTML tables, date formats, timezone markings, metadata and MIME structure. Remove passenger names, addresses, ticket numbers and actual booking references. Unsupported layouts remain inspectable rather than being guessed.

After migration, manually verify discovery beyond 50 messages, repeat/two-tab import, ignore/reload/restore, cancellation review, and two-account access isolation in a test database. Historical legacy IDs across different emails are not automatically migrated.

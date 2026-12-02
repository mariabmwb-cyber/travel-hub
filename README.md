# Travel Hub v0.3.1 — Trip-centered Travel Organizer

Travel Hub is a Next.js/TypeScript travel organizer backed by Supabase Auth and
Postgres. This release adds a trip-centered workspace and Gmail-linked accommodation,
activity/event and ground transport imports, building on the v0.2.0 flight integration.

## Security baseline

v0.3.1 hardens Gmail callback, connection confirmation and token-refresh/read error
logging. Only fixed operation labels, numeric HTTP status and allowlisted error codes
are logged; provider objects, messages, request configurations and credentials are omitted.
OAuth behavior and stored data are unchanged. The consolidated read-only
[pre-deployment preflight](supabase/pre-deployment-preflight.sql) inspects schema, RLS,
indexes and aggregate integrity counts without exposing mailbox or credential data.

Next.js and eslint-config-next are pinned to 16.4.5, the minimum patched release
for the [November 2026 Next.js advisories](https://github.com/vercel/next.js/releases/tag/v16.4.5).
This is a patch update from 16.4.3; React and React DOM remain at 19.3.0.
A scoped dependency override keeps Next's TypeScript ESLint tooling at 8.73.0,
which uses patched minimatch for [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249).
The lockfile updates the ESLint-only transitive dependency cross-spawn from 7.0.6 to
7.1.2 for [CVE-2026-137199](https://github.com/advisories/GHSA-ghv9-86vm-4v8m),
within its existing compatible range. No override or unrelated upgrade was required.
No build security check is disabled. Dependency versions should remain locked;
review future security updates before changing these pins.

## Application functionality

- Email/password registration and sign-in through Supabase.
- Create, edit and delete trips; manage trip events and manual bookings.
- View bookings and events together in a trip timeline.
- Track transport and accommodation requirements.
- Open a trip and use **Add to trip / Import from Gmail → Search → Select email → Review → Save**.
- Manage the Gmail connection in **Settings**; optional automatic discovery stays there too.
- Review and import flights or hotel stays into an existing trip; edit/delete stays in the trip Bookings tab.

## Trip-centered planner redesign

The dashboard emphasizes upcoming journeys, with chronological ordering, a nearest-trip
highlight and country flags/simple covers. Valid calendar ranges derive Upcoming,
In progress and Past for display only. Tentative or unrecognized free-form date labels
remain unchanged; no derived dates or status are written back to the database.

Each trip has its own reloadable `/trips/[id]` page with Overview, Itinerary and Bookings
tabs. Overview summarizes flights, accommodation, ground transport and activities, the
existing Needed / Not needed settings, notes and time-review warnings. The itinerary
derives separate flight departure/arrival and hotel check-in/check-out entries from
existing records; it never creates extra database records. Bookings are grouped into
compact cards with consistent edit/delete and original-confirmation actions.

**Add to trip** offers Gmail, Flight, Accommodation, Ground transport, Activity or event,
and Note. Manual entries do not need Gmail or confirmation numbers. Optional information
is collapsed under Additional details. Notes reuse trip details and existing booking/event
notes fields; no redesign migration is required.

Flight cards, itinerary entries and edit forms share airport-local time conversion.
Unknown or conflicting historical time evidence is listed under **Overview → Flight
times to review**, without rewriting stored timestamps. Editing another field preserves
an unresolved timestamp until verified local values and airport codes are supplied.
Technical notes, serialized JSON and `GMAIL_IMPORT_V1` provenance are hidden from product
views and editable human notes, while the underlying import metadata is preserved.

Gmail search ranks likely confirmations first and groups unknown messages, promotions,
review requests and reminders separately. All matches remain accessible. Selecting a
recognized confirmation opens review directly; unknown messages first ask for a booking
type. The current trip and reliably extracted fields remain preselected. Original email
links stay available inside the form. Related changes/cancellations are matched only
within loaded results using a shared thread, explicit reference or itinerary fields;
they do not automatically change or cancel existing bookings.

The synthetic Chromium suite covers dashboard/trip navigation, direct URL reloads,
all three tabs, manual entries, Gmail search/review and layouts at 1280px, 375px and
390px. Screenshots are saved locally under `.local/ui-check/`. Live Gmail acceptance
testing and physical iPhone checks remain manual; the browser suite uses synthetic
authenticated/database adapters and does not change Supabase records.

## Accommodation integration

The existing paginated Gmail reader, OAuth connection, classification, review/import
endpoint, Ignore/Restore table and duplicate indexes are shared with flights. Searches
have no email-receipt date limit and include unknown hotel senders through subject and
itinerary terms. Future stays and stays in progress are selected by check-out date.

## Adding a booking from a trip

Gmail review supports **Flights**, **Accommodation**, **Activity or event** and
**Ground transport**. Open **Add to trip → Import from Gmail** and search normally.
Unknown messages can be completed manually in any of these categories. Provider-independent
assistance only uses explicit labelled fields; no provider-specific or AI parsing was added.

Activities require an event name and date. Times, venue/address, total price/currency,
reference, seat/sector and notes are optional. Ground transport requires departure and
arrival locations plus a departure date; operator, service number, clocks, arrival date,
price/currency, seat and reference are optional. An unspecified transport type remains
Other rather than being guessed as a train or bus. Times are retained as provided; no
venue/station timezone or missing arrival date is inferred.

Both types reuse `bookings`: activities use `booking_type = 'other'`, and ground transport
uses the chosen existing transport type (or Other with ground metadata). Calendar dates
and optional local clocks are stored in hidden `BOOKING_DETAILS_V1` notes metadata alongside
the existing Gmail import manifest. Existing provider, price, currency, location and
confirmation columns are reused. One imported booking creates one database record;
itinerary entries are derived, without duplicate `trip_events` rows. **No new migration
or dependency is required.** Editing preserves Gmail source identity and provenance.

Imports re-read the authenticated Gmail source, verify trip ownership, validate all fields
and reconcile only the two known duplicate constraints. Persisted status is separated by
booking kind, so an imported activity or transport is never mistaken for a flight.
The new paths are tested with sanitized synthetic emails, not validated against real
event/transport providers. Review currently handles one activity or one transport leg per
selected message/type; add further legs or events separately.

The accepted planner layout is retained. Local SVG flags avoid Windows country-code
glyphs, with a neutral destination fallback for unsupported flags. The nearest upcoming
trip has a calendar-day countdown. Essentials and itinerary entries navigate to their
corresponding details, requirements sit within their categories, and itinerary headings
include English weekdays. Known airport names accompany codes. An outside-trip date
warning is advisory and never changes trip dates or blocks a confirmed save.
The existing transport Needed / Not needed setting remains shared by flights and ground
transport; its scope is labelled in both cards.

Trip details are the primary booking workspace, on desktop and mobile. Choose
**Add to trip → Import from Gmail**, enter keywords such as `Aegean`, `hotel Milan`,
`Booking.com`, `HRS`, a property name or a booking reference, and select an email.
Gmail's native search syntax is passed through without extra discovery filters.
Search terms are sent in an authenticated POST body so private references do not
appear in the application's request URLs. Results include subject, sender,
received date, a short Gmail snippet, source link and persisted import status.
**Load more emails** continues the same query; classification does not hide matches.

Parsing is optional assistance. Reliably detected fields are prefilled; unknown
emails let the user choose Flights, Accommodation, Activity or event, or Ground transport
and fill in the booking manually.
The responsive review dialogs preselect the current trip, validate required fields
and require confirmation. The server re-reads the source message before import:
manual selection can recover an unknown confirmation but cannot override detected
cancellations, modifications, promotions, boarding passes, payment notices or other
known non-booking messages. Those messages remain visible with their original links.
Ownership checks, Gmail source links and existing duplicate indexes remain in force.

The main sidebar contains no Gmail discovery controls or technical results.
**Settings** contains Gmail connection/reconnection and collapsed **Automatic booking
discovery (optional)**, including the existing filters, Ignore/Restore and diagnostics.
No diagnostic export is required for the normal booking workflow. Generic links such
as “car rentals” are not treated as property names or automatic accommodation bookings.

Booking.com LodgingReservation JSON-LD/microdata, HRS HTML tables and generic direct
hotel labelled confirmations are supported. Common English, Spanish and German labels
and full month names are recognized. **These accommodation paths have synthetic fixture
validation only; real-world hotel emails have not yet been validated.** PDF-only or
unfamiliar templates may need manual completion.

Property name and check-in/check-out dates are required. City/address, optional hotel-local
times, reference, provider, total price/currency, explicit free cancellation conditions
and deadline, original Gmail link and notes are retained. Dates are stored as calendar
strings in accommodation_details; missing times stay empty, with no midnight/UTC guess.
Nights are calculated from calendar dates and do not change over DST or browser timezones.
Ambiguous slash dates require review. Prices come from explicit booking totals, not nightly
rates, deposits or tax lines. Ambiguous currencies (such as an unqualified dollar symbol)
are left blank.

Partially recognized confirmations have an expandable assessment and **Review & complete
accommodation** action. The same responsive, keyboard-accessible dialog shell used by
flights supports corrections, missing values, trip selection, confirmation and dirty-close
warnings. The server re-reads the original message and validates the source, ownership and
fields before inserting. Cancellation/modification, reminders, arrival instructions,
payments, review requests and marketing remain in **Other messages and diagnostics**;
they never silently create, cancel or update bookings.

Accommodation imports use stable property/date/city identities with the existing Gmail
unique indexes and source manifests. Reloaded **Already imported** status works even when
the parser is incomplete. Both recognized duplicate-constraint races are reconciled;
unrelated database failures remain errors. Editing preserves the original Gmail identity
and manifest. Ignore/Restore persists through the existing table. Accommodation cards in
Trip Essentials show dates/nights, address, total, cancellation deadline and the original
confirmation, with Edit/Delete. New manual hotel entries use the same calendar-date fields
and authenticated server validation. Historical rows are not backfilled automatically.

## Gmail flight integration

Gmail OAuth requests the read-only Gmail scope. Authentication, signed OAuth state,
pending-connection confirmation and encrypted refresh-token storage run on the
server. Server credentials and encryption keys must never use a NEXT_PUBLIC prefix.

Discovery searches across all email receipt dates. Results are paginated in batches
of 50; **Search older emails** continues the search, including old confirmations for
future flights. A bounded, per-user/account in-memory cache reduces repeated Gmail
message reads. The email receipt date is not treated as the flight departure date.

Supported parser paths:

| Airline | Supported formats and status |
| --- | --- |
| Ryanair | Schema.org FlightReservation microdata and JSON-LD; recognition/import verified manually. |
| Wizz Air | Reviewed HTML itinerary tables and explicitly labelled English itineraries; details/import verified manually. |
| Aegean Airlines | Multiple vertical and parallel-column itinerary layouts, plus structured/labelled formats. Automatic recognition remains incomplete; manual completion/import is verified. |

Missing itinerary information stays unknown. Multiple flight segments are handled
individually. PDF-only tickets and attachment-only itineraries are not parsed.

### Optional automatic classification and discovery

A reusable classifier combines sender context, subject, body signals, parsed
segments and structured metadata. **Unrecognized** contains booking confirmations
and plausible confirmations that require review. **Other messages and diagnostics**
retains promotions, boarding passes, check-in reminders, ancillary offers,
cancellations, schedule changes, financial notifications and unrelated messages.
Standalone credits, refunds, vouchers, balance notices and payment receipts are
excluded without excluding genuine new itineraries merely because they mention payment.

Excluded messages remain accessible through original Gmail links. Cancellation and
schedule-change messages do not create bookings or automatically update existing
bookings. Classification is heuristic, so review exclusions when investigating misses.

### Manual booking review and completion

Open **Parsing assessment** to see safe itinerary fields extracted server-side
from the original Gmail message, plus the missing fields. The assessment does not
show raw email bodies, passenger/contact/payment information or booking references.

**Review & complete booking** opens a responsive modal. Correct or fill flight
numbers, airport codes, dates and local times; add/remove segments; choose an
existing trip; check the confirmation box; then explicitly confirm import. Edited
fields trigger a warning before closing/discarding the draft. Drafts are not saved
as bookings until import succeeds. No diagnostic export is required.

The server re-reads the original Gmail source, rejects cancelled or excluded
messages, validates every segment and checks trip ownership. Reviewed segments are
inserted as one batch using the user's Supabase JWT, so existing RLS applies.
No missing values, airport codes, years or timezone offsets are invented.

### Imported status, duplicates and Ignore/Restore

Imported status uses persisted Gmail source IDs and source links, including manually
completed flights, independently of later parser success. Partial confirmations offer
unmatched segments. New reviewed imports retain completion metadata in the existing
notes field. Historical rows are not rewritten; when an old row does not establish
the total number of segments, the interface shows that uncertainty.

Stable flight IDs and database uniqueness prevent repeated imports. Only SQLSTATE
23505 naming bookings_import_dedup or bookings_gmail_source_unique is treated as a
relevant duplicate; unrelated errors remain errors. Reviewed imports recheck known
races rather than silently changing existing trips or bookings. Very old imports
with different source IDs across different emails may still require manual review.

**Ignore** persists candidates in Supabase. **View ignored** and **Restore** survive
reloads. Imported bookings retain their original Gmail links.

### Airport-local times

Each endpoint uses its own airport timezone for UTC storage, display and editing.
The current mapping includes mainland/Balearic Spain, the Canary Islands, Greece,
and selected European airports. Date-specific DST rules come from the runtime's
IANA timezone data. Explicit email offsets are respected. Unknown airports and DST
ambiguities are not guessed; manual review requires an airline-provided UTC offset
when automatic conversion cannot resolve the time. Existing historical timestamps
are not automatically repaired or backfilled.

## Local development

Use Node.js 24 (the version used for this milestone's checks), npm, and an existing
Travel Hub Supabase project. From the repository root:

```sh
npm ci
npm run dev
```

Open http://localhost:3000 and sign in. Create an existing trip before importing.
Configure Supabase's site/redirect URLs for local sign-in and a Google OAuth web
client with the callback http://localhost:3000/api/gmail/callback. Enable the Gmail
API and configure consent/test-user access for the Google project as appropriate.
The Google callback must match GOOGLE_REDIRECT_URI exactly.

Set these variables locally in .env.local; obtain actual values from your own
projects. Do not commit the file or copy its contents into logs or issues.

| Variable | Purpose |
| --- | --- |
| NEXT_PUBLIC_SUPABASE_URL | Supabase project URL. |
| NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY | Browser-safe Supabase publishable key. |
| SUPABASE_SECRET_KEY | Server-only privileged Supabase key. |
| GOOGLE_CLIENT_ID | Google OAuth client ID. |
| GOOGLE_CLIENT_SECRET | Server-only Google OAuth client secret. |
| GOOGLE_REDIRECT_URI | Exact Gmail OAuth callback URL. |
| GMAIL_TOKEN_ENCRYPTION_KEY | Server-only AES key: 64 hexadecimal characters representing 32 random bytes. |
| GMAIL_OAUTH_STATE_SECRET | Independent strong random server-only OAuth signing secret. |

Use the existing secrets when connecting to an existing database; replacing the
encryption key makes previously encrypted Gmail refresh tokens unreadable.
Production builds need the configured environment and network access for the
Google fonts imported by next/font. Building does not deploy the application.

## Supabase requirements and migrations

The repository assumes the existing Travel Hub schema: trips, bookings, trip_events,
gmail_connections and gmail_oauth_pending, including their existing defaults and
constraints. It is not a complete greenfield database bootstrap.

Before first enabling persisted Ignore and the Gmail-specific unique index:

1. Review/run the read-only [preflight query](supabase/gmail-discovery-preflight.sql)
   against the target project. Inspect columns, ownership policies, indexes and duplicates.
2. Separately review/apply [202611160001_gmail_discovery.sql](supabase/migrations/202611160001_gmail_discovery.sql)
   if not already applied. Do not blindly reapply it to an unknown schema.

The migration adds gmail_ignored_bookings with per-user RLS and the partial unique
bookings_gmail_source_unique index on bookings(user_id, source_item_id) for Gmail
sources. It is transactional, verifies compatible existing objects, and fails on
duplicates rather than deleting data. It does not modify trips or Gmail connections.
It has no automatic execution hook in development, tests, build or release commands.

For v0.3.0, review **[202611260001_accommodation_details.sql](supabase/migrations/202611260001_accommodation_details.sql)**
and apply it only after explicit project-owner approval. **This release does not apply it. Verify the target project before deployment; if the
column and constraint already exist, review their definitions instead of assuming
the migration is outstanding.**
It adds one nullable JSONB column, accommodation_details, because existing start_at/end_at
are timestamptz and cannot represent calendar-only stays without inventing a time/zone.
Existing title, provider, location, confirmation_number, price, currency, notes and Gmail
source columns are reused. The transaction has a short lock timeout, verifies an existing
column's type and adds an object-type check. It does not rewrite/delete rows or change
RLS, indexes, trips or Gmail connections, and can be rerun against its own resulting schema.
Existing flight discovery/import continues without this migration; accommodation writes
show an actionable error until the new column exists. The application validates the JSON
fields; the database constraint intentionally only enforces an object at this stage.

Existing trips/bookings policies must enforce ownership, including trip linkage.
Gmail connection and pending OAuth tables are accessed by privileged server code;
RLS with no client policies intentionally denies browser access. Gmail connections
must support one connection per user and the existing user_id upsert semantics.
Review live definitions rather than relying only on client-side user filters.

## Validation

```sh
npx tsc --noEmit
npm test
npm run lint
npm run test:review-ui
npm run build
npm audit
```

The browser suite uses installed Chromium with synthetic data, checking the real
flight and accommodation review components and project CSS at desktop and 375px widths, keyboard focus,
validation, dirty-close warnings, add/remove controls and persisted status after
import. Set REVIEW_TEST_BROWSER to a Chromium executable if it is not in a standard
Windows Chrome/Edge location. It does not call Gmail or write to Supabase.
It also checks the real trip workspace and Settings with synthetic adapters: sidebar
cleanup, targeted search/pagination, visible unrecognized and non-booking matches,
manual type choice, current-trip preselection, import and persisted status.

Public regression fixtures are synthetic or contain sanitized structural templates
with synthetic itinerary values. Optional real diagnostic fixtures stay under
.local/gmail-fixtures/ and are excluded from Git. Local browser assets/screenshots
stay under .local/ui-check/. Environment files, diagnostic exports and backup ZIPs
must remain excluded from commits.

## Release acceptance

Manual acceptance of the redesigned planner, trip navigation, itinerary, booking cards,
Gmail search, activity/transport manual imports, original links and persisted import status
is complete; overall usability was rated 4/5. Automated parser checks remain synthetic
validation and do not imply reliable extraction from arbitrary real messages.
See [RELEASE_NOTES.md](RELEASE_NOTES.md) for the v0.3.0 release scope and prerequisites.

## Known limitations

- Real activity and ground transport emails currently provide little or no automatic
  field extraction. Manual completion and original Gmail source linking work and were
  accepted. AI-assisted extraction is planned for a future release and is not included.
- Automatic Aegean extraction is incomplete. Use manual review instead of assuming
  that every real confirmation layout, airport or full date is recognized.
- Flight labelled-text recognition primarily covers tested English layouts. Accommodation
  English/Spanish/German support is synthetic-tested; unfamiliar templates need manual review.
- PDF/attachment-only itineraries are not parsed. Ground transport assistance is limited
  to explicit labelled fields; there are no provider-specific transport parsers.
- Accommodation review handles one stay per email. If multiple properties are detected,
  the UI warns that additional stays must be entered individually in the trip.
- Duplicate identity is conservative and text-based; differently spelled property names,
  changed dates/cities, or confirmations lacking consistent provenance can require review.
- The browser suite uses synthetic endpoints; real provider extraction and physical iPhone
  behavior are not proven by these automated checks. Target-project migration status
  remains a deployment prerequisite.
- Airport/timezone coverage is deliberately finite; DST overlaps require explicit review.
- Diagnostics are development/localhost-only and still require human privacy review.
- Ignore snapshots and completion metadata are not a mailbox-wide synchronization
  system. Cancellation/change notices are not silently applied to existing bookings.
- Legacy records can lack enough provenance to prove a confirmation is fully imported.
- Existing lint warnings are reported separately; no lint errors are accepted.

See [GMAIL_IMPORT_UPDATE.md](GMAIL_IMPORT_UPDATE.md) for implementation notes and
[GMAIL_DIAGNOSTICS.md](GMAIL_DIAGNOSTICS.md) for optional local diagnostics.

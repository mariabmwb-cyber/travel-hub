# Travel Hub v0.2.0 — Gmail Flight Booking Integration

Travel Hub is a Next.js/TypeScript travel organizer backed by Supabase Auth and
Postgres. This milestone adds Gmail flight discovery, review and import.

## Security baseline

Next.js and eslint-config-next are pinned to 16.4.5, the minimum patched release
for the [November 2026 Next.js advisories](https://github.com/vercel/next.js/releases/tag/v16.4.5).
This is a patch update from 16.4.3; React and React DOM remain at 19.3.0.
A scoped dependency override keeps Next's TypeScript ESLint tooling at 8.73.0,
which uses patched minimatch for [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249).
No build security check is disabled. Dependency versions should remain locked;
review future security updates before changing these pins.

## Application functionality

- Email/password registration and sign-in through Supabase.
- Create, edit and delete trips; manage trip events and manual bookings.
- View bookings and events together in a trip timeline.
- Track transport and accommodation requirements.
- Connect a Gmail account, discover confirmations and import flights into an existing trip.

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

### Classification and discovery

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
```

The browser suite uses installed Chromium with synthetic data, checking the real
review component and project CSS at desktop and 375px widths, keyboard focus,
validation, dirty-close warnings, add/remove controls and persisted status after
import. Set REVIEW_TEST_BROWSER to a Chromium executable if it is not in a standard
Windows Chrome/Edge location. It does not call Gmail or write to Supabase.

Public regression fixtures are synthetic or contain sanitized structural templates
with synthetic itinerary values. Optional real diagnostic fixtures stay under
.local/gmail-fixtures/ and are excluded from Git. Local browser assets/screenshots
stay under .local/ui-check/. Environment files, diagnostic exports and backup ZIPs
must remain excluded from commits.

## Known limitations

- Automatic Aegean extraction is incomplete. Use manual review instead of assuming
  that every real confirmation layout, airport or full date is recognized.
- Classification and labelled-text parsing primarily cover tested English layouts;
  unfamiliar languages/templates can require manual review.
- PDF/attachment-only itineraries, hotels and trains have no automatic Gmail parser.
- Airport/timezone coverage is deliberately finite; DST overlaps require explicit review.
- Diagnostics are development/localhost-only and still require human privacy review.
- Ignore snapshots and completion metadata are not a mailbox-wide synchronization
  system. Cancellation/change notices are not silently applied to existing bookings.
- Legacy records can lack enough provenance to prove a confirmation is fully imported.
- Existing lint warnings are reported separately; no lint errors are accepted.

See [GMAIL_IMPORT_UPDATE.md](GMAIL_IMPORT_UPDATE.md) for implementation notes and
[GMAIL_DIAGNOSTICS.md](GMAIL_DIAGNOSTICS.md) for optional local diagnostics.

# Travel Hub releases

## v0.3.1 — Gmail logging security hardening

- Replace complete provider/database error logging in the Gmail callback and connection
  confirmation routes with fixed operation names, numeric HTTP status and allowlisted codes.
- Apply the same diagnostic boundary to Gmail message reading, including automatic token
  refresh failures. Arbitrary error names, messages, stacks, headers, cookies, requests,
  response bodies and credentials are never serialized by the logger.
- Regression tests use synthetic secrets and real route adapters to verify redaction,
  OAuth redirects/cookie cleanup, connection errors and successful pending handoff.
- Add `supabase/pre-deployment-preflight.sql`, a consolidated read-only metadata and
  aggregate-count report. It neither applies migrations nor returns personal record data.
- No dependency updates, functionality changes, schema changes or data migrations.
- Release validation: TypeScript, all 94 tests, full lint (zero errors, two existing
  warnings), production build and dependency audit. Live Supabase preflight is left
  for the owner to run; production deployment is not part of this patch.

## v0.3.0

## Accepted milestone

- Trip-centered dashboard and dedicated trip pages with Overview, Itinerary and Bookings.
- Targeted Gmail search from a trip, pagination and current-trip preselection.
- Review, complete and import flights, accommodation, activities/events and ground transport.
- Original Gmail confirmation links, persisted import status, Ignore/Restore and existing
  duplicate protection; cancellations and changes never silently update bookings.
- Calendar-only hotel dates, derived nights, accommodation editing and explicit cancellation details.
- Mobile review dialogs, clickable itinerary/Essentials, flags, countdown, airport names,
  clearer flight clocks and advisory warnings for dates outside a trip.

Manual acceptance is complete, with overall usability rated 4/5. The accepted layout
and existing authentication, encrypted Gmail OAuth credentials, ownership validation
and RLS mechanisms are preserved. No existing records are migrated or backfilled by release commands.

## Security update

The only dependency version change since v0.2.0 is the development-only transitive
`cross-spawn` dependency: **7.0.6 → 7.1.2**, through ESLint's existing `^7.0.6` range.
The minimum patched 7.x version is 7.1.0, according to
[CVE-2026-137199 / GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m).
No override, forced audit fix, security-check bypass or unrelated upgrade was introduced.

## Known limitations

- Real activity and ground transport messages currently provide little or no automatic
  extraction. Manual completion and Gmail source linking work. AI-assisted extraction
  is planned for a future release; there is no AI integration in v0.3.0.
- Automatic Aegean recognition remains incomplete; use manual review/completion.
- Accommodation parsers and generic event/transport field assistance have synthetic
  regression coverage, not comprehensive real-provider validation. Attachments are not parsed.
- Review supports one hotel stay, activity or ground transport leg per email/type.
  Enter additional stays/events/legs separately. Flight confirmations support multiple segments.
- Local calendar dates and explicit clocks are preserved; unknown time zones and missing
  arrival dates are not inferred. Historical flight warnings require manual verification;
  old timestamps are never silently corrected.
- Flights and ground transport share the existing Needed / Not needed setting.
- Text-based duplicate identities can require review for differently worded confirmations.
- Full lint has two pre-existing login navigation warnings and no errors.

## Release validation

- TypeScript and all 89 regression tests passed.
- Full-project lint passed with zero errors and the two existing login warnings.
- Production build and synthetic Chromium checks at 1280px, 375px and 390px passed.
- npm dependency audit reports zero vulnerabilities; the installed tree contains only
  cross-spawn 7.1.2. No application dependency versions changed.
- Public fixture review and configured-secret/path scans exclude private diagnostics,
  raw emails, environment files, screenshots and backup archives.
- The reported Turbopack cache failure was not reproduced: the existing development
  server served login, dashboard and a trip route successfully, with no cache error in
  its current log. A second server was refused because one was already running; the
  existing server was not interrupted. No cache deletion or configuration workaround
  was introduced. Restart-specific recurrence therefore remains unverified.

## Deployment prerequisites

1. Review the target Supabase schema and existing ownership RLS/unique indexes. The existing
   Gmail discovery migration and its read-only preflight remain documented in README.
2. Verify `bookings.accommodation_details` and its object constraint. If absent, separately
   approve and apply `supabase/migrations/202611260001_accommodation_details.sql` before hotel
   writes. This nullable JSONB addition preserves calendar-only dates; it does not rewrite
   data, change RLS or replace existing columns. This release does not apply migrations.
3. Configure production Supabase and Gmail OAuth callback/consent settings, retaining the
   existing encryption/signing secrets. Never expose server secrets through public variables.
4. Install from the lockfile with `npm ci`; validate and deploy separately. Creating/pushing
   this release does not deploy the application.

Private diagnostics, environment files, original emails and local screenshots are excluded
from the release. Public fixtures are synthetic or sanitized structural regression templates.

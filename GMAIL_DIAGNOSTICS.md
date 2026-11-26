# Local Gmail diagnostic workflow

The supplied Wizz fixture retains a complete itinerary. The newest Aegean export
uses parallel departure/arrival columns rather than the earlier vertical layout.
Its saved assessment still reports zero complete segments; its payload contains no
calendar year/full date or usable airport code. The parser now supports that layout,
but a new complete export is needed to verify the actual itinerary values. Public
structural tests use synthetic values; missing real values are never invented.

## Generate fixtures

1. Run `npm run dev` and open Travel Hub at `http://localhost:3000` (or the port
   printed by Next.js). Diagnostics are disabled outside development and localhost.
2. Sign in, connect Gmail, and click **Find upcoming flights**. Search older pages
   if needed, then open **Review unrecognized or undated emails**. Messages classified
   as promotions, operational notices or unrelated content are accessible under the
   collapsed **Other messages and diagnostics** section instead.
3. On an original Wizz Air or Aegean message, choose **Export redacted diagnostic**.
   Open the original email separately to identify personal values. Enter passenger
   names, booking references and any other sensitive values, one per line. Each
   entered value and its individual words are also removed from the final preview.
4. Choose **Prepare redacted preview**. The server fetches that one message from
   your connected account and returns only a sanitized fixture. No raw email is
   downloaded, logged, written to disk, or sent to another service by this feature.
5. Review the readable itinerary preview, not JSON. Check city names, airports, full
   calendar dates, clock times and all segments survived. The counts compare segments
   and complete itineraries before and after redaction. If a private value remains,
   add it to the removal list and prepare again. Confirm the review checkbox only
   after checking every part. Redaction cannot guarantee complete anonymization.
6. Click **Save local fixture**. Save or move the file into
   `C:\maria\projects\travel-hub\.local\gmail-fixtures\` (create that folder if
   needed). Keep the generated `.gmail-diagnostic.json` suffix. Both this folder
   and filenames with that suffix anywhere in the repository are Git-ignored.
7. Repeat for at least one Wizz Air and one Aegean confirmation. If available,
   include return/multi-leg confirmations and cancellation messages separately.
   Tell Codex when the files are ready locally. Do not paste raw emails into chat.

The exporter accepts original sender domains wizzair.com/wizzair.hu and
aegeanair.com/aegeanair.gr, including subdomains. Forwarded messages from personal
addresses are rejected. PDF/attachment bodies are omitted; PDF-only confirmations
need a separate, manually anonymized sample. No database migration is required.

## What is retained

The fixture uses readable `payload.text` strings and nested `parts` with MIME
types. `diagnosticPayload` in `lib/gmail-diagnostic.ts` reconstructs Gmail's
base64url payload for parser tests. HTML tables and nesting, supported Schema.org
fields and explicit flight numbers are retained. Version 2 exports crop detected
itinerary tables, retaining city names, airport codes and split calendar dates in
their route/date cells, while other text uses the conservative redactor. Other
email sections are omitted. If no table is detected, a conservative fallback is
used and the preview warns that fields may still be missing. No JSON editing is
required. Report the segment/table counts if the preview still lacks route fields.

Headers, Gmail IDs, attachment IDs, filenames, URLs, scripts (except sanitized
Schema.org JSON-LD), CSS, comments and tracking attributes are omitted. The browser
shows HTML only as text; it never renders the original email. Download names use
random IDs, not Gmail IDs or booking references. Personal-value input is transient
and is not included in the fixture.

## Marketing filtering

A reusable classifier combines sender context, subject, opening body text, parsed
flights and structured metadata. Unrecognized contains only confirmations and
plausible confirmations with missing fields. Promotions, boarding passes, check-in
reminders, ancillary offers, cancellations, schedule changes and unrelated messages
remain under **Other messages and diagnostics**, with reasons and original-email
links. These exclusions cannot import or modify bookings. Generic booking links in
newsletter footers do not override promotional evidence. Classification remains
heuristic; inspect the diagnostic section to investigate false negatives.

## Validation

Run `npm test`, `npx tsc --noEmit`, and `npm run lint`. Diagnostics stay Git-ignored,
including files accidentally saved with a second .json extension. Existing Ryanair
and Wizz import behavior, Ignore and Restore remain intact. Duplicate handling
accepts only SQLSTATE 23505 explicitly naming bookings_import_dedup or
bookings_gmail_source_unique; unrelated errors are surfaced. Tests cover error
handling, not the live database's concurrency behavior or index definitions.

"use client";

import { useState } from "react";
import { supabase } from "../../lib/supabase";

export default function GmailDiagnosticExport({ messageId }: { messageId: string }) {
  const [open, setOpen] = useState(false);
  const [personalValues, setPersonalValues] = useState("");
  const [preview, setPreview] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function prepare() {
    setBusy(true); setError(""); setPreview(""); setReviewed(false);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Please sign in again.");
      const response = await fetch('/api/gmail/diagnostic', {
        method: 'POST', headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messageId, personalValues: personalValues.split('\n').map(value => value.trim()).filter(Boolean) }),
        cache: 'no-store',
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to prepare fixture.');
      setPreview(JSON.stringify(result, null, 2));
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to prepare fixture.'); }
    finally { setBusy(false); }
  }

  function download() {
    try {
      const result = JSON.parse(preview);
      const url = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `${result.airline === 'wizz' ? 'wizz' : 'aegean'}-${crypto.randomUUID()}.gmail-diagnostic.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { setError('The edited preview must remain valid JSON.'); }
  }

  return <div className="mt-2">
    <button type="button" className="text-xs text-blue-700 underline" onClick={() => {
      setOpen(!open); setPreview(""); setPersonalValues(""); setReviewed(false); setError("");
    }}> {open ? 'Close diagnostic export' : 'Export redacted diagnostic'}</button>
    {open && <div className="mt-2 space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-3 text-xs">
      <p>Local development only. Export keeps only detected itinerary tables, including cities, airport codes, full dates and times. Passenger, contact and payment sections, headers, private links and attachments are omitted. If no itinerary table is detected, the conservative redacted fallback is used.</p>
      <label className="block">Passenger names and other personal values to remove, one per line. Include names that could also be travel words, such as May.
        <textarea value={personalValues} onChange={event => { setPersonalValues(event.target.value); setReviewed(false); setPreview(''); }} rows={3} maxLength={10000} autoComplete="off" spellCheck={false} className="mt-1 w-full rounded border p-2" />
      </label>
      <button type="button" disabled={busy} onClick={prepare} className="rounded border bg-white px-3 py-2 disabled:opacity-50">{busy ? 'Preparing...' : 'Prepare redacted preview'}</button>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {preview && <>
        <p>Review the readable itinerary below before saving. If any private detail remains, add it to the removal list above and prepare the preview again. No JSON editing is required. Automatic redaction still requires your review.</p>
        <p>{JSON.parse(preview).itineraryTables ?? 0} itinerary tables detected. {JSON.parse(preview).itineraryTables ? "Check cities, dates and flight times are intact." : "No supported table found; this fallback may still lack itinerary fields."}</p>
        {JSON.parse(preview).parserAssessment && <p>Parser check: {JSON.parse(preview).parserAssessment.originalSegments} original segments / {JSON.parse(preview).parserAssessment.exportedSegments} exported segments; {JSON.parse(preview).parserAssessment.originalComplete} complete originally / {JSON.parse(preview).parserAssessment.exportedComplete} complete after redaction.</p>}
        {JSON.parse(preview).parserAssessment?.exportedComplete < JSON.parse(preview).parserAssessment?.exportedSegments && <p role="status" className="text-amber-800">This fixture still has missing airports or full dates. It can diagnose the layout, but cannot verify complete flight import. Check the readable preview before saving.</p>}
        <label className="block">Redacted itinerary preview
          <textarea readOnly value={JSON.parse(preview).reviewText ?? "No readable itinerary text."} rows={14} spellCheck={false} className="mt-1 w-full rounded border p-2 font-mono" />
        </label>
        <label className="flex gap-2"><input type="checkbox" checked={reviewed} onChange={event => setReviewed(event.target.checked)} />I reviewed this fixture and removed all remaining personal information.</label>
        <button type="button" disabled={!reviewed} onClick={download} className="rounded bg-[#24483e] px-3 py-2 text-white disabled:opacity-50">Save local fixture</button>
        <p>Save or move the file into .local/gmail-fixtures/ in this project. That folder and all *.gmail-diagnostic.json files are excluded from Git. Do not remove the filename suffix.</p>
      </>}
    </div>}
  </div>;
}

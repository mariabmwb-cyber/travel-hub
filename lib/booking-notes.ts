function technicalLine(line: string): boolean {
  return /^\s*(?:GMAIL_IMPORT_V\d+\b|BOOKING_DETAILS_V\d+\b|Flight [A-Z0-9]+\.|Airport[- ]local time|Manually reviewed from Gmail|source_item_id\b|(?:flight|accommodation|activity|ground|[a-f0-9]{12,}):|"[^"]+"\s*:)/i.test(line) || /^\s*[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\s*$/i.test(line) || /^\s*[{}\[\],]\s*$/.test(line);
}
/** Keep opaque import provenance intact, separately from editable human notes. */
function noteParts(notes: string | null | undefined) {
  const lines = (notes ?? '').split('\n'), visible: string[] = [], hidden: string[] = [];
  for (let index = 0; index < lines.length; index++) {
    let structuredEnd = -1;
    if (/^\s*[{[]/.test(lines[index])) {
      for (let end = index; end < lines.length; end++) {
        try { const value = JSON.parse(lines.slice(index, end + 1).join('\n')); if (value && typeof value === 'object') { structuredEnd = end; break; } } catch { /* May be a multiline object. */ }
      }
    }
    if (structuredEnd >= index) { hidden.push(...lines.slice(index, structuredEnd + 1)); index = structuredEnd; }
    else (technicalLine(lines[index]) ? hidden : visible).push(lines[index]);
  }
  return { visible: visible.join('\n').trim(), hidden: hidden.join('\n') };
}
export function visibleBookingNotes(notes: string | null): string { return noteParts(notes).visible; }
export function mergeBookingNotes(original: string | null | undefined, edited: string): string | null {
  return [noteParts(edited).visible, noteParts(original).hidden].filter(Boolean).join('\n') || null;
}

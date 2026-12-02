
import "server-only";

import { NextResponse } from "next/server";
import { google } from "googleapis";

import { getAuthenticatedUser } from "../../../../lib/supabase-server";
import { supabaseAdmin } from "../../../../lib/supabase-admin";
import { decryptGmailToken } from "../../../../lib/gmail-encryption";
import { findBookingDates } from "../../../../lib/booking-dates";
import { gmailKeywordQuery } from '@/lib/gmail-search';
import { gmailMessageAssistance } from '@/lib/gmail-message-assistance';

// Gmail message bodies are immutable. Bound this private, per-user cache and
// discard it after five minutes; no email bodies are written to disk.
const messageCache = new Map<string, { expires: number; message: import("googleapis").gmail_v1.Schema$Message }>();

// Keep private search terms (including booking references) out of application URLs/logs.
// Both entry points use the same authenticated reader and per-user message cache.
export async function POST(request: Request) {
  let body;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid search request.' }, { status: 400 }); }
  if (!body || typeof body.q !== 'string' || (body.pageToken !== undefined && typeof body.pageToken !== 'string')) return NextResponse.json({ error: 'Invalid search request.' }, { status: 400 });
  const url = new URL(request.url);
  url.search = '';
  url.searchParams.set('q', body.q);
  if (body.pageToken) url.searchParams.set('pageToken', body.pageToken);
  return GET(new Request(url, { headers: request.headers }));
}

async function mapInBatches<T, R>(items: T[], read: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let offset = 0; offset < items.length; offset += 5) {
    results.push(...await Promise.all(items.slice(offset, offset + 5).map(read)));
  }
  return results;
}

export async function GET(request: Request) {
  let keywordQuery: string | null;
  try { keywordQuery = gmailKeywordQuery(new URL(request.url).searchParams); }
  catch { return NextResponse.json({ error: 'Enter a Gmail search query of up to 1,000 characters.' }, { status: 400 }); }
  const authorization = request.headers.get("authorization");

  if (!authorization?.startsWith("Bearer ")) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401 }
    );
  }

  const user = await getAuthenticatedUser(
    authorization.slice(7)
  );

  if (!user) {
    return NextResponse.json(
      { error: "Invalid session" },
      { status: 401 }
    );
  }

  const { data: connection, error } = await supabaseAdmin
    .from("gmail_connections")
    .select("encrypted_refresh_token, google_email")
    .eq("user_id", user.id)
    .single();

  if (error || !connection?.encrypted_refresh_token) {
    return NextResponse.json(
      { error: "Gmail is not connected" },
      { status: 404 }
    );
  }

  try {
    const oauth2Client = new google.auth.OAuth2(
      process.env.GOOGLE_CLIENT_ID,
      process.env.GOOGLE_CLIENT_SECRET,
      process.env.GOOGLE_REDIRECT_URI
    );

    oauth2Client.setCredentials({
      refresh_token: decryptGmailToken(
        connection.encrypted_refresh_token
      ),
    });

    const gmail = google.gmail({
      version: "v1",
      auth: oauth2Client,
    });

    const pageToken = new URL(request.url).searchParams.get("pageToken") || undefined;
    if (pageToken && pageToken.length > 2048) return NextResponse.json({ error: "Invalid page token" }, { status: 400 });
    const result = await gmail.users.messages.list({
      userId: "me",
      q: keywordQuery ?? '{category:travel subject:booking subject:confirmation subject:reservation subject:itinerary subject:cancellation subject:cancelled subject:reserva subject:confirmacion subject:confirmación subject:buchung subject:reservierung subject:hotel subject:accommodation ("check-in" "check-out") ("anreise" "abreise") ("entrada" "salida" "reserva") from:booking.com from:hrs.de from:hrs.com from:ryanair.com from:wizzair.com from:aegeanair.com}',
      pageToken,
      fields: "messages(id,threadId),nextPageToken",
      maxResults: 50,
    });


const messages = await mapInBatches(
  result.data.messages ?? [], async (message) => {
    const cacheKey = `${user.id}:${connection.google_email}:${message.id}`;
    const cached = messageCache.get(cacheKey);
    const details = cached && cached.expires > Date.now() ? { data: cached.message } : await gmail.users.messages.get({
  userId: "me",
  id: message.id!,
  format: "full",
  fields: "id,threadId,payload,snippet,internalDate",
});
    if (!cached || cached.expires <= Date.now()) {
      for (const [key, entry] of messageCache) if (entry.expires <= Date.now()) messageCache.delete(key);
      if (messageCache.size >= 500) messageCache.delete(messageCache.keys().next().value!);
      messageCache.set(cacheKey, { expires: Date.now() + 300_000, message: details.data });
    }

    const headers = details.data.payload?.headers ?? [];

    function getHeader(name: string) {
      return (
        headers.find(
          (header) =>
            header.name?.toLowerCase() === name.toLowerCase()
        )?.value ?? ""
      );
    }

  
const assistance = gmailMessageAssistance(details.data.payload, { from: getHeader('From'), subject: getHeader('Subject') });
const { text: emailText, flights: flightBookings, stays: accommodationBookings, cancelled, classification } = assistance;

const dateCandidates = findBookingDates(
  `${getHeader("Subject")}\n${emailText}`
);

return {
  id: message.id,
  threadId: message.threadId,
  subject: getHeader("Subject"),
  from: getHeader("From"),
  date: details.data.internalDate ? new Date(Number(details.data.internalDate)).toISOString() : getHeader("Date"),
  snippet: keywordQuery ? (details.data.snippet ?? '').slice(0, 240) : undefined,
  detectedKind: assistance.detectedKind,
  reviewAllowed: assistance.reviewAllowed,
  dateCandidates: dateCandidates.slice(0, 10),
  accommodationBookings,
  itineraryDrafts: assistance.itineraryDrafts,
  bookingKind: (assistance.detectedKind === 'flight' || assistance.detectedKind === 'accommodation' ? assistance.detectedKind : null) ?? (accommodationBookings.length || /hotel|accommodation|booking\.com|hrs\.|alojamiento|unterkunft/i.test(getHeader('From') + ' ' + getHeader('Subject')) ? 'accommodation' : 'flight'),
  flightBookings: flightBookings.map(flight => ({ ...flight, cancelled: flight.cancelled || cancelled || classification.kind === 'cancellation' })),
  cancelled: cancelled || classification.kind === 'cancellation',
  classification,
  parsingAssessment: assistance.parsingAssessment,
  marketing: classification.kind === 'promotion',
};

  }
);

return NextResponse.json({ messages, diagnosticsAvailable: process.env.NODE_ENV === 'development' && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(request.url).hostname), nextPageToken: result.data.nextPageToken ?? null }, { headers: { "Cache-Control": "private, no-store" } });

  } catch (error) {
    console.error("Gmail reading failed", error instanceof Error ? error.name : "Unknown error");

    return NextResponse.json(
      { error: "Failed to read Gmail messages" },
      { status: 500 }
    );
  }
}

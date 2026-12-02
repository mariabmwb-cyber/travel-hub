"use client";
import { useEffect, useId, useRef, useState } from 'react';
import BookingReviewDialog from './BookingReviewDialog';
import GmailConnectButton from './GmailConnectButton';
import GmailConnectionHandler from './GmailConnectionHandler';
import GmailBookingSearch from './GmailBookingSearch';

export default function TravelSettings({ trips, onImported }: { trips: { id: string; destination: string; dates: string }[]; onImported: () => void }) {
  const [open, setOpen] = useState(false), [connectionStatus, setConnectionStatus] = useState('');
  const dialog = useRef<HTMLDialogElement>(null), titleId = useId();
  useEffect(() => {
    const parameters = new URLSearchParams(window.location.search);
    if (!parameters.has('gmail_pending') && !parameters.has('gmail_error')) return;
    const timer = window.setTimeout(() => setOpen(true), 0);
    return () => window.clearTimeout(timer);
  }, []);
  return <>
    <GmailConnectionHandler onStatus={setConnectionStatus} />
    <button type="button" onClick={() => setOpen(true)} className="min-h-11 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm">Settings</button>
    {open && <BookingReviewDialog dialogRef={dialog} titleId={titleId} dirty={false} busy={false} onClose={() => setOpen(false)}><div className="booking-review-form">
      <header className="booking-review-header"><h2 id={titleId} className="text-lg font-semibold">Settings</h2><button type="button" onClick={() => setOpen(false)} className="min-h-11 rounded-lg border px-3 py-2">Close</button></header>
      <div className="booking-review-body space-y-6">
        <section className="space-y-3"><h3 className="font-semibold">Gmail connection</h3><p className="text-sm text-gray-600">Connect or reconnect Gmail here. To add a booking, open a trip and choose Add booking from Gmail.</p><GmailConnectButton />{connectionStatus && <p role="status" className="text-sm">{connectionStatus}</p>}</section>
        <details><summary className="min-h-11 cursor-pointer py-2 font-medium">Automatic booking discovery (optional)</summary><p className="mt-2 text-sm text-gray-600">Browse suggested bookings across your mailbox, including ignored bookings. Keyword search inside a trip is usually quicker.</p><GmailBookingSearch trips={trips} onImported={onImported} /></details>
      </div>
      <footer className="booking-review-footer"><button type="button" onClick={() => setOpen(false)} className="min-h-11 rounded-lg border px-4 py-2">Done</button></footer>
    </div></BookingReviewDialog>}
  </>;
}

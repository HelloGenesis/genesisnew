"use client";

import { useEffect, useRef, useState } from "react";

import { joinWaitlist } from "@/app/actions/waitlist";
import { hireEvent } from "@/lib/hire/events";

export function WaitlistForm({ slug, name: productName }: { slug: string; name: string }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [state, setState] = useState<{ ok: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const attempt = useRef("");
  useEffect(() => {
    attempt.current = crypto.randomUUID();
  }, []);

  if (state?.ok) return <p role="status" className="text-body text-bone">{state.message}</p>;

  return (
    <form
      className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        const result = await joinWaitlist({ slug, name, email, attempt: attempt.current }).catch(() => ({ ok: false, message: "We couldn't reach our server. Please try again." }));
        if (result.ok) hireEvent("subscription_waitlist", { product: slug });
        setState(result);
        setBusy(false);
      }}
    >
      <label className="block">
        <span className="sr-only">Your name</span>
        <input required autoComplete="name" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-xl border border-bone/15 bg-raised px-4 py-3 text-bone outline-none focus-visible:border-brand" />
      </label>
      <label className="block">
        <span className="sr-only">Email</span>
        <input required type="email" autoComplete="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-xl border border-bone/15 bg-raised px-4 py-3 text-bone outline-none focus-visible:border-brand" />
      </label>
      <button disabled={busy} className="min-h-12 rounded-full bg-brand px-6 font-medium text-on-brand disabled:opacity-60">
        {busy ? "Adding…" : `Join the ${productName} waitlist`}
      </button>
      {state && !state.ok && <p role="alert" className="text-small text-red-400 sm:col-span-3">{state.message}</p>}
    </form>
  );
}

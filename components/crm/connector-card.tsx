"use client";

import { Copy } from "lucide-react";
import { useState, useTransition } from "react";

import { createConnectorLink, revokeConnectorLink, setConnectorUsers } from "@/app/(crm)/admin/actions/connector";

type Link = { id: string; label: string; createdAt: string; lastUsedAt?: string; who: string; mine: boolean; allowed: boolean };
type Panel = { links: Link[]; owners: { id: string; name: string; email: string | null }[]; allowed: string[] | null; me: string };
const when = (d?: string) => (d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "never");

/**
 * CHATGPT / CLAUDE (Genesis, 27 Oct 2026): your own secret link for the CRM's
 * connector (app/api/mcp). Shown once; switch it off here any time.
 */
export function ConnectorCard({ links, owners, allowed, me }: Panel) {
  const on = (id: string) => allowed === null || allowed.includes(id);
  const iMay = on(me);
  const [label, setLabel] = useState("ChatGPT");
  const [made, setMade] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-4 text-[0.875rem]">
      <p className="text-ash">
        Use the CRM from ChatGPT or Claude: drop in screenshots, Excel sheets or agency roster PDFs and ask it to make or update an influencer plan, find creators, add numbers and rates, or log reach-outs. It works with your account and permissions; it can add and update but not delete, and never messages anyone.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">
          <span className="crm-label">Name it</span>
          <input value={label} onChange={(e) => setLabel(e.target.value)} className="crm-input w-48" placeholder="ChatGPT" />
        </label>
        <button type="button" disabled={pending || !iMay} title={iMay ? undefined : "Not turned on for your account (Who can use it, below)"} onClick={() => start(async () => { const r = await createConnectorLink(label); setMade(r.url); setCopied(false); })} className="crm-btn crm-btn-primary crm-btn-sm">
          Make my connector link
        </button>
      </div>
      {made && (
        <div className="space-y-2 rounded-xl border border-[#ffc516] p-3">
          <p className="text-bone">Your link (shown once; keep it private, like a password):</p>
          <p className="flex items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-lg bg-[var(--hover-wash)] px-2 py-1 text-[0.8125rem]">{made}</code>
            <button type="button" onClick={() => void navigator.clipboard.writeText(made).then(() => setCopied(true))} className="crm-btn crm-btn-secondary crm-btn-sm"><Copy className="size-4" aria-hidden /> {copied ? "Copied" : "Copy"}</button>
          </p>
          <ol className="list-decimal space-y-1 pl-5 text-ash">
            <li><b className="text-bone">ChatGPT</b>: Settings → Apps &amp; Connectors → Advanced → turn on Developer mode; then Create (connector), name it “Genesis CRM”, paste the link as the MCP server URL, authentication “No authentication”, and create. In a chat, pick it from the + menu.</li>
            <li><b className="text-bone">Claude</b>: Settings → Connectors → Add custom connector, paste the link.</li>
            <li>Then ask, e.g. “Make an influencer plan for Sun Pharma from these screenshots” or “Add this agency roster PDF to the database”.</li>
          </ol>
        </div>
      )}
      {links.length > 0 && (
        <div className="space-y-1.5">
          <p className="crm-label">All links in the CRM</p>
          <ul className="divide-y divide-[var(--glass-border)] rounded-xl border border-[var(--glass-border)]">
            {links.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span>
                  <span className="text-bone">{l.label}</span> <span className="text-[0.8125rem] text-ash">· {l.mine ? "yours" : l.who} · made {when(l.createdAt)} · last used {when(l.lastUsedAt)}</span>
                  {!l.allowed && <span className="ml-2 rounded-full border border-[var(--glass-border)] px-2 py-0.5 text-[0.6875rem] text-ash">Not working: account not allowed</span>}
                </span>
                <form action={revokeConnectorLink}>
                  <input type="hidden" name="id" value={l.id} />
                  <button className="text-[0.8125rem] text-ash hover:text-[#dc2626]">Switch off</button>
                </form>
              </li>
            ))}
          </ul>
        </div>
      )}
      {/* WHO CAN USE IT (Genesis, 15 Dec 2026): ticked owners only; others' links stop working. */}
      <form action={setConnectorUsers} className="space-y-2 rounded-xl border border-[var(--glass-border)] p-3">
        <p className="crm-label">Who can use it</p>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {owners.map((o) => (
            <label key={o.id} className="flex items-center gap-2">
              <input type="checkbox" name="user" value={o.id} defaultChecked={on(o.id)} />
              <span className="text-bone">{o.name}{o.id === me ? " (you)" : ""}</span>
              {o.email && <span className="text-[0.75rem] text-ash">{o.email}</span>}
            </label>
          ))}
        </div>
        <p className="text-[0.75rem] text-ash">{allowed === null ? "Right now every owner can." : `Right now: ${owners.filter((o) => on(o.id)).map((o) => (o.id === me ? "you" : o.name)).join(", ") || "nobody"}.`} Anyone unticked can&apos;t make a link, and their existing links stop working.</p>
        <button className="crm-btn crm-btn-secondary crm-btn-sm">Save</button>
      </form>
    </div>
  );
}

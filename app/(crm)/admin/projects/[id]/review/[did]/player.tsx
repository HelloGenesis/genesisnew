"use client";

import { useRef } from "react";

/** How a version's link plays here: a video file, a Drive or YouTube embed, an image, or just a link. */
export function embedOf(url: string): { kind: "video" | "frame" | "link"; src: string } {
  try {
    const u = new URL(url);
    if (/\.(mp4|webm|mov|m4v)$/i.test(u.pathname)) return { kind: "video", src: url };
    /* Images from other sites are blocked by the site's image policy, so they open as links. */
    if (u.hostname.endsWith("drive.google.com")) {
      const id = /\/d\/([^/]+)/.exec(u.pathname)?.[1] ?? u.searchParams.get("id");
      if (id) return { kind: "frame", src: `https://drive.google.com/file/d/${id}/preview` };
    }
    if (u.hostname.endsWith("youtube.com") || u.hostname === "youtu.be") {
      const id = u.hostname === "youtu.be" ? u.pathname.slice(1) : u.searchParams.get("v");
      if (id) return { kind: "frame", src: `https://www.youtube-nocookie.com/embed/${id}` };
    }
  } catch {}
  return { kind: "link", src: url };
}

export const clock = (n: number) => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, "0")}`;

/**
 * The version on screen. A video file can be paused and its time put into the
 * comment form ("At now"), and a comment's time jumps the video there.
 * Embedded players (Drive, YouTube) can't be read, so their times are typed.
 */
export function Player({ url, label, id }: { url: string; label: string; id: string }) {
  const e = embedOf(url);
  const ref = useRef<HTMLVideoElement>(null);
  return (
    <figure className="min-w-0">
      <figcaption className="mb-2 flex items-center justify-between text-[0.8125rem] text-ash">
        <span>{label}</span>
        <a href={url} target="_blank" rel="noopener noreferrer" className="hover:text-bone">Open ↗</a>
      </figcaption>
      <div className="overflow-hidden rounded-xl bg-black/40">
        {e.kind === "video" && <video ref={ref} id={`player-${id}`} src={e.src} controls preload="metadata" className="aspect-video w-full" />}
        {e.kind === "frame" && <iframe src={e.src} title={label} allow="autoplay; fullscreen" className="aspect-video w-full" />}
        {e.kind === "link" && <a href={url} target="_blank" rel="noopener noreferrer" className="flex h-24 items-center justify-center text-bone underline">This version opens outside the CRM ↗</a>}
      </div>
    </figure>
  );
}

/** Puts the player's current time into a time field ("At now"). */
export function NowButton({ player, field }: { player: string; field: string }) {
  return (
    <button
      type="button"
      className="crm-btn crm-btn-sm crm-btn-secondary"
      onClick={() => {
        const v = document.getElementById(`player-${player}`) as HTMLVideoElement | null;
        const f = document.getElementById(field) as HTMLInputElement | null;
        if (v && f) f.value = clock(v.currentTime);
      }}
    >
      Now
    </button>
  );
}

/** A comment's time: jumps the video there when it can. */
export function Seek({ player, at, until }: { player: string; at: number; until: number | null }) {
  return (
    <button
      type="button"
      className="rounded-md bg-[var(--hover-wash)] px-1.5 py-0.5 font-mono text-[0.75rem] text-bone hover:ring-1 hover:ring-[var(--glass-border)]"
      onClick={() => {
        const v = document.getElementById(`player-${player}`) as HTMLVideoElement | null;
        if (v) {
          v.currentTime = at;
          v.focus();
        }
      }}
      aria-label={`Go to ${clock(at)}`}
    >
      {clock(at)}{until !== null ? `–${clock(until)}` : ""}
    </button>
  );
}

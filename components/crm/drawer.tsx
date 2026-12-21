"use client";

import { X } from "lucide-react";
import { useEffect, useRef } from "react";

/**
 * A PANEL FROM THE RIGHT for short edits (pay a due, add an account) without
 * leaving the page. A native <dialog>: Escape and the backdrop close it, focus
 * stays inside. Full width on a phone.
 */
export function Drawer({ label, title, children, tone = "secondary", size = "sm", open: startOpen = false }: { label: React.ReactNode; title: string; children: React.ReactNode; tone?: "primary" | "secondary" | "ghost"; size?: "sm" | "md"; open?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (startOpen) ref.current?.showModal();
  }, [startOpen]);
  return (
    <>
      <button type="button" onClick={() => ref.current?.showModal()} className={tone === "ghost" ? "text-[0.8125rem] font-semibold text-bone underline-offset-4 hover:underline" : `crm-btn crm-btn-sm crm-btn-${tone}`}>
        {label}
      </button>
      <dialog
        ref={ref}
        aria-label={title}
        onClick={(e) => e.target === ref.current && ref.current?.close()}
        className="crm-drawer m-0 ml-auto h-dvh max-h-none w-full max-w-full border-l border-[var(--glass-border)] bg-[var(--crm-panel)] p-0 text-bone backdrop:bg-black/50 sm:max-w-[28rem] data-[size=md]:sm:max-w-[36rem]"
        data-size={size}
      >
        <div className="flex h-full flex-col">
          <header className="flex items-center justify-between gap-4 border-b border-[var(--glass-border)] px-6 py-4">
            <h2 className="text-[1.125rem] font-semibold">{title}</h2>
            <button type="button" onClick={() => ref.current?.close()} aria-label="Close" className="rounded-lg p-1.5 text-ash hover:bg-[var(--hover-wash)] hover:text-bone">
              <X className="size-5" aria-hidden />
            </button>
          </header>
          <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        </div>
      </dialog>
    </>
  );
}

"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { hireEvent, type HireEvent } from "@/lib/hire/events";

/** A link that records one non-personal hiring event when it's used. */
export function TrackedLink({ href, event, props, className, children }: { href: string; event: HireEvent; props?: Record<string, string>; className?: string; children: ReactNode }) {
  return (
    <Link href={href} className={className} onClick={() => hireEvent(event, props)}>
      {children}
    </Link>
  );
}

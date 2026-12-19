"use client";

import { useEffect } from "react";

import { hireEvent, type HireEvent } from "@/lib/hire/events";

/** Fires one non-personal analytics event when the page opens. */
export function TrackView({ event, props }: { event: HireEvent; props?: Record<string, string> }) {
  const key = JSON.stringify(props ?? {});
  useEffect(() => {
    hireEvent(event, JSON.parse(key));
  }, [event, key]);
  return null;
}

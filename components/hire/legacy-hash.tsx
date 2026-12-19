"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * OLD #pricing / #plans LINKS (the redesign, Genesis, 20 Dec 2026). A link
 * to a division page's pricing block, shared before the redesign, opens the
 * division's Start a Project page instead. A hash never reaches the server,
 * so this has to happen here.
 */
export function LegacyHash({ to }: { to: string }) {
  const router = useRouter();
  useEffect(() => {
    const check = () => {
      if (window.location.hash === "#pricing" || window.location.hash === "#plans") router.replace(to);
    };
    check();
    window.addEventListener("hashchange", check);
    return () => window.removeEventListener("hashchange", check);
  }, [router, to]);
  return null;
}

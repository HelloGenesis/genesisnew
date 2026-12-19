"use client";

import { GlassButton } from "@/components/genesis/glass-button";
import { hireEvent } from "@/lib/hire/events";

export function SimilarProjectLink({ href, slug }: { href: string; slug: string }) {
  return (
    <GlassButton href={href} variant="brand" arrow onClick={() => hireEvent("case_study_similar_project", { study: slug })}>
      Start a similar project
    </GlassButton>
  );
}

"use client";

import { usePathname } from "next/navigation";

import { GlassButton } from "@/components/genesis/glass-button";
import { divisionForPath, divisions } from "@/lib/hire/briefs";
import { cn } from "@/lib/utils";

/**
 * A DIVISION PAGE'S TWO BUTTONS (the redesign, Genesis, 20 Dec 2026): Start
 * a Project, to the division's own brief page, and Explore Subscriptions.
 * They used to be View Pricing and Book a 15-min Call; there is no division
 * price grid and no call to book any more.
 */
export function VerticalCtas({
  size = "lg",
  stacked = false,
  className,
}: {
  size?: "md" | "lg";
  stacked?: boolean;
  className?: string;
}) {
  const division = divisionForPath(usePathname() ?? "");
  return (
    <div className={cn("flex flex-wrap gap-3", stacked && "lg:flex-col lg:items-stretch", className)}>
      <GlassButton href={division ? divisions[division].briefPath : "/start-a-project"} variant="brand" size={size} arrow magnetic>
        Start a Project
      </GlassButton>
      <GlassButton href="/pricing" variant="glass" size={size} arrow>
        Explore Subscriptions
      </GlassButton>
    </div>
  );
}

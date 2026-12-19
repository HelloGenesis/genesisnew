import type { Metadata } from "next";

import { DivisionBriefPage, type BriefSearch } from "@/components/hire/division-brief-page";
import { divisions } from "@/lib/hire/briefs";
import { pageMetadata } from "@/lib/seo";

const d = divisions["ai-lab"];

export const metadata: Metadata = pageMetadata({
  title: `Start a project · ${d.short}`,
  description: `${d.briefTitle} ${d.briefIntro}`.slice(0, 158),
  path: d.briefPath,
});

export default function AiLabStartProjectPage({ searchParams }: { searchParams: BriefSearch }) {
  return <DivisionBriefPage division="ai-lab" searchParams={searchParams} />;
}

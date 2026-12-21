import { DuesPage } from "../dues-page";

export const metadata = { title: "Receivables" };

export default async function Receivables({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  return <DuesPage direction="IN" sp={await searchParams} />;
}

import { DuesPage } from "../dues-page";

export const metadata = { title: "Payables" };

export default async function Payables({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  return <DuesPage direction="OUT" sp={await searchParams} />;
}

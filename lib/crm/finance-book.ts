import "server-only";

import { cookies } from "next/headers";

import { requireStaff, type Viewer } from "./session";

/**
 * Which book Finance shows: the real one, or the demo book (fictional,
 * resettable, frozen on 21 Dec 2026). Chosen per browser; Genesis's own
 * finance team only, never an agency CRM.
 */
export const BOOK_COOKIE = "finance_book";

export async function financeViewer(): Promise<{ viewer: Viewer; demo: boolean }> {
  const viewer = await requireStaff("finance");
  if (viewer.workspaceId) {
    const { redirect } = await import("next/navigation");
    redirect("/admin");
  }
  const demo = (await cookies()).get(BOOK_COOKIE)?.value === "demo";
  return { viewer, demo };
}

import { NextResponse } from "next/server";

import { fetchContent } from "@/lib/crm/drive";
import { findReceipt } from "@/lib/crm/receipts";
import { can, getViewer, staffAccess } from "@/lib/crm/session";

export const dynamic = "force-dynamic";

/** A receipt, to finance and owners only. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  if (staffAccess(viewer) !== "granted" || !can(viewer, "finance") || viewer!.workspaceId) return new NextResponse("Not found", { status: 404 });
  const receipt = await findReceipt((await params).id);
  if (!receipt) return new NextResponse("Not found", { status: 404 });
  const upstream = await fetchContent(receipt.id, null);
  if (!upstream.ok || !upstream.body) return new NextResponse("Unavailable", { status: 502 });
  const plain = receipt.name.normalize("NFKD").replace(/[^\x20-\x7e]+/g, " ").replace(/["\\]/g, "").trim() || "receipt";
  return new NextResponse(upstream.body, { headers: { "Content-Type": receipt.mimeType, "Cache-Control": "private, max-age=3600", "Content-Disposition": `inline; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(receipt.name)}` } });
}

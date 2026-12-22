import "server-only";

import { getPrisma } from "@/lib/db";

import { getViewer } from "./session";

/**
 * Who may act for which creators in the portal (Genesis, 21 Dec 2026): only
 * a verified email that staff granted, not revoked. A representative sees
 * only the creators they were granted; rates only when allowed. Client
 * prices, margins and other creators' terms are never loaded here.
 */
export async function creatorPortal() {
  const viewer = await getViewer();
  if (!viewer || viewer.demo) return { viewer, grants: [] as Grant[] };
  const user = await getPrisma(null).user.findUnique({ where: { id: viewer.id }, select: { email: true, emailVerified: true } });
  if (!user?.email || !user.emailVerified) return { viewer, grants: [] as Grant[] };
  const grants = await getPrisma(null).creatorAccess.findMany({ where: { email: user.email.toLowerCase(), revokedAt: null }, select: { creatorId: true, role: true, canSeeRates: true, canBill: true, creator: { select: { name: true, handle: true } } } });
  return { viewer, grants };
}
export type Grant = { creatorId: string; role: string; canSeeRates: boolean; canBill: boolean; creator: { name: string; handle: string } };

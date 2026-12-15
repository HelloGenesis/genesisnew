import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { getPrisma } from "@/lib/db";

/**
 * THE CONNECTOR LINKS (Genesis, 27 Oct 2026: "run it from my ChatGPT or other
 * AI platform"). Each person makes their own secret link in Integrations and
 * pastes it into ChatGPT (or Claude) once; it acts as them, with their
 * permissions, until they switch it off. Only a hash of the secret is kept.
 */
const PREFIX = "mcp-key:";
const hash = (secret: string) => createHash("sha256").update(secret).digest("hex");

type KeyRecord = { userId: string; label: string; createdAt: string; lastUsedAt?: string };

/** A new link's secret, shown once. */
export async function createConnectorKey(userId: string, label: string) {
  const secret = `gmk_${randomBytes(24).toString("base64url")}`;
  const value: KeyRecord = { userId, label: label.slice(0, 60) || "ChatGPT", createdAt: new Date().toISOString() };
  await getPrisma().appSetting.create({ data: { key: PREFIX + hash(secret), value: JSON.stringify(value) } });
  return secret;
}

export async function connectorKeys(userId: string) {
  const rows = await getPrisma().appSetting.findMany({ where: { key: { startsWith: PREFIX } } });
  return rows
    .map((r) => ({ id: r.key.slice(PREFIX.length, PREFIX.length + 12), ...(JSON.parse(r.value) as KeyRecord) }))
    .filter((k) => k.userId === userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Every link in the CRM, with who made it: for the owners to see and switch off (Genesis, 15 Dec 2026). */
export async function allConnectorKeys() {
  const prisma = getPrisma();
  const rows = await prisma.appSetting.findMany({ where: { key: { startsWith: PREFIX } } });
  const keys = rows.map((r) => ({ id: r.key.slice(PREFIX.length, PREFIX.length + 12), ...(JSON.parse(r.value) as KeyRecord) }));
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(keys.map((k) => k.userId))] } }, select: { id: true, name: true, email: true } });
  const who = new Map(users.map((u) => [u.id, u.name || u.email || "Unknown"]));
  return keys.map((k) => ({ ...k, who: who.get(k.userId) ?? "A removed account" })).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Switches a link off (by the start of its hash, as listed): your own, or anyone's with `any` (owners). */
export async function revokeConnectorKey(userId: string, id: string, any = false) {
  if (!/^[0-9a-f]{12}$/.test(id)) return;
  const rows = await getPrisma().appSetting.findMany({ where: { key: { startsWith: PREFIX + id } } });
  for (const r of rows) if (any || (JSON.parse(r.value) as KeyRecord).userId === userId) await getPrisma().appSetting.delete({ where: { key: r.key } });
}

/*
 * WHO MAY USE THE CONNECTOR (Genesis, 15 Dec 2026: "connect mine with my
 * account only as of now, later will add other users"). A list of user ids;
 * not set means every owner, as before. Anyone not on it can't make a link,
 * and links they already have stop working.
 */
const ALLOWED = "mcp-allowed";
export async function connectorAllowed(): Promise<string[] | null> {
  const row = await getPrisma().appSetting.findUnique({ where: { key: ALLOWED } });
  if (!row) return null;
  try {
    const ids = JSON.parse(row.value) as unknown;
    return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : null;
  } catch {
    return null;
  }
}
export async function setConnectorAllowed(ids: string[]) {
  const value = JSON.stringify([...new Set(ids)]);
  await getPrisma().appSetting.upsert({ where: { key: ALLOWED }, create: { key: ALLOWED, value }, update: { value } });
}
export async function mayUseConnector(userId: string) {
  const ids = await connectorAllowed();
  return ids === null || ids.includes(userId);
}

/** Whose link this is, or null. Notes when it was last used. */
export async function userForConnectorKey(secret: string): Promise<string | null> {
  if (!/^gmk_[A-Za-z0-9_-]{20,}$/.test(secret)) return null;
  const row = await getPrisma().appSetting.findUnique({ where: { key: PREFIX + hash(secret) } });
  if (!row) return null;
  const rec = JSON.parse(row.value) as KeyRecord;
  /* At most once a minute. */
  if (!rec.lastUsedAt || Date.now() - new Date(rec.lastUsedAt).getTime() > 60_000) {
    await getPrisma().appSetting.update({ where: { key: row.key }, data: { value: JSON.stringify({ ...rec, lastUsedAt: new Date().toISOString() }) } }).catch(() => undefined);
  }
  return rec.userId;
}

/** Everything the ChatGPT / Claude card shows an owner: every link, the owners, who's allowed. */
export async function connectorPanel(me: string) {
  const prisma = getPrisma();
  const [links, owners, allowed] = await Promise.all([
    allConnectorKeys(),
    prisma.staffRole.findMany({ where: { role: "OWNER", user: { workspaceId: null } }, select: { user: { select: { id: true, name: true, email: true } } } }),
    connectorAllowed(),
  ]);
  return {
    links: links.map((l) => ({ id: l.id, label: l.label, createdAt: l.createdAt, lastUsedAt: l.lastUsedAt, who: l.who, mine: l.userId === me, allowed: allowed === null || allowed.includes(l.userId) })),
    owners: owners.map((o) => ({ id: o.user.id, name: o.user.name || o.user.email || "Owner", email: o.user.email })),
    allowed,
    me,
  };
}

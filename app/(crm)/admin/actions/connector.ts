"use server";

import { revalidatePath } from "next/cache";

import { recordAuditLog } from "@/lib/audit";
import { createConnectorKey, mayUseConnector, revokeConnectorKey, setConnectorAllowed } from "@/lib/crm/mcp-keys";
import { appUrl } from "@/lib/crm/notify";
import { usesAi } from "@/lib/crm/scope";
import { requireStaff } from "@/lib/crm/session";

/** A new ChatGPT / Claude connector link for the signed-in person (lib/crm/mcp-keys); shown once. */
export async function createConnectorLink(label: string) {
  const viewer = await requireStaff();
  if (!usesAi(viewer)) throw new Error("Nova Copilot is open to the owners only.");
  if (!(await mayUseConnector(viewer.id))) throw new Error("The ChatGPT / Claude connector isn't turned on for your account. An owner can add you under Who can use it.");
  const secret = await createConnectorKey(viewer.id, label);
  await recordAuditLog({ action: "connector.created", entity: "user", entityId: viewer.id, actorId: viewer.id, metadata: { label: label.slice(0, 60) } });
  revalidatePath("/admin/settings");
  return { url: appUrl(`/api/mcp/${secret}`) };
}

export async function revokeConnectorLink(form: FormData) {
  const viewer = await requireStaff();
  /* Owners can switch off anyone's link, e.g. one from an account no longer used. */
  await revokeConnectorKey(viewer.id, String(form.get("id") ?? ""), usesAi(viewer));
  await recordAuditLog({ action: "connector.revoked", entity: "user", entityId: viewer.id, actorId: viewer.id, metadata: { id: String(form.get("id") ?? "") } });
  revalidatePath("/admin/settings");
  revalidatePath("/admin/assistant/settings");
}

/** Who may use the connector: the ticked owners (lib/crm/mcp-keys). Owners only. */
export async function setConnectorUsers(form: FormData) {
  const viewer = await requireStaff();
  if (!usesAi(viewer)) throw new Error("Owners only.");
  const ids = form.getAll("user").map(String).filter(Boolean);
  await setConnectorAllowed(ids);
  await recordAuditLog({ action: "connector.users", entity: "user", entityId: viewer.id, actorId: viewer.id, metadata: { users: ids } });
  revalidatePath("/admin/settings");
  revalidatePath("/admin/assistant/settings");
}

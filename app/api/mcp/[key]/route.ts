import { NextResponse } from "next/server";
import { z } from "zod";

import { mayUseConnector, userForConnectorKey } from "@/lib/crm/mcp-keys";
import { CRM_INSTRUCTIONS as INSTRUCTIONS, TOOLS } from "@/lib/crm/mcp-tools";
import { inWorkspace } from "@/lib/crm/request-workspace";
import { usesAi } from "@/lib/crm/scope";
import { staffAccess, viewerForUser } from "@/lib/crm/session";
import { isDatabaseConfigured } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * THE CRM AS A CONNECTOR FOR CHATGPT AND CLAUDE (Model Context Protocol,
 * "Streamable HTTP", answered statelessly as plain JSON). The secret link
 * (lib/crm/mcp-keys) says who is asking; the tools (lib/crm/mcp-tools) run
 * as them. GET (a server-sent event stream) isn't offered: every answer
 * comes straight back on the POST.
 */


type RpcRequest = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };

const result = (id: RpcRequest["id"], value: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result: value });
const failure = (id: RpcRequest["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

/*
 * WHY A LINK IS REFUSED, IN WORDS (Genesis, 19 Dec 2026: ChatGPT said only
 * "The MCP server denied access"). Opened in a browser, the link says whether
 * it works and, if not, why. Only someone holding the link can see this.
 */
async function check(key: string): Promise<{ ok: true; name: string } | { ok: false; why: string }> {
  if (!isDatabaseConfigured()) return { ok: false, why: "The CRM's database isn't configured." };
  if (!/^gmk_[A-Za-z0-9_-]{20,}$/.test(key)) return { ok: false, why: "This isn't a whole connector link: part of it is missing. Copy it again from the CRM (Setup → Integrations → ChatGPT / Claude); it ends in a long code after /api/mcp/gmk_." };
  const userId = await userForConnectorKey(key);
  if (!userId) return { ok: false, why: "This link was switched off, or was never made. Make a new one in the CRM: Setup → Integrations → ChatGPT / Claude → Make my connector link." };
  if (!(await mayUseConnector(userId))) return { ok: false, why: "The connector isn't turned on for this account. In the CRM, Setup → Integrations → ChatGPT / Claude → Who can use it: tick the account and Save." };
  const viewer = await viewerForUser(userId);
  if (!viewer) return { ok: false, why: "The account this link belongs to no longer exists." };
  const access = staffAccess(viewer);
  if (access === "forbidden" || access === "signin") return { ok: false, why: "The account this link belongs to isn't on the CRM team any more." };
  if (!usesAi(viewer)) return { ok: false, why: "The connector is for owners (super admins) only, and this account isn't one." };
  return { ok: true, name: viewer.name || viewer.email || "you" };
}

export async function GET(request: Request, { params }: { params: Promise<{ key: string }> }) {
  /* An MCP client asking for an event stream: not offered (every answer comes back on the POST). */
  if ((request.headers.get("accept") ?? "").includes("text/event-stream")) return new NextResponse("Use POST (MCP Streamable HTTP).", { status: 405, headers: { Allow: "POST" } });
  const r = await check((await params).key);
  const text = r.ok ? `This connector link works. It acts as ${r.name}. Paste it into ChatGPT or Claude as the MCP server URL, with no authentication.` : `This connector link doesn't work: ${r.why}`;
  return new NextResponse(text, { status: r.ok ? 200 : 401, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
export async function DELETE() {
  return new NextResponse("Use POST (MCP Streamable HTTP).", { status: 405, headers: { Allow: "POST" } });
}

export async function POST(request: Request, { params }: { params: Promise<{ key: string }> }) {
  if (!isDatabaseConfigured()) return NextResponse.json(failure(null, -32603, "Not configured"), { status: 503 });
  const { key } = await params;
  /* Nova Copilot is for the owners only (lib/crm/scope usesAi), and only those ticked under Who can use it. */
  const ok = await check(key);
  if (!ok.ok) {
    console.warn("[mcp] refused:", ok.why.split(".")[0]);
    return NextResponse.json(failure(null, -32001, ok.why), { status: 401 });
  }
  const viewer = (await viewerForUser((await userForConnectorKey(key))!))!;
  let body: RpcRequest | RpcRequest[];
  try {
    body = (await request.json()) as RpcRequest | RpcRequest[];
  } catch {
    return NextResponse.json(failure(null, -32700, "Parse error"), { status: 400 });
  }
  const batch = Array.isArray(body) ? body : [body];
  const answers = [];
  for (const msg of batch) {
    /* Notifications (no id) need no answer. */
    if (msg.id === undefined || msg.id === null) continue;
    answers.push(await handle(msg, viewer));
  }
  if (!answers.length) return new NextResponse(null, { status: 202 });
  return NextResponse.json(Array.isArray(body) ? answers : answers[0]);
}

async function handle(msg: RpcRequest, viewer: NonNullable<Awaited<ReturnType<typeof viewerForUser>>>) {
  switch (msg.method) {
    case "initialize":
      return result(msg.id, {
        protocolVersion: typeof msg.params?.protocolVersion === "string" ? msg.params.protocolVersion : "2025-06-18",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "genesis-crm", title: "Nova Copilot · Genesis Media CRM", version: "1.0.0" },
        instructions: INSTRUCTIONS,
      });
    case "ping":
      return result(msg.id, {});
    case "tools/list":
      return result(msg.id, {
        tools: TOOLS.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: z.toJSONSchema(t.input),
          annotations: { readOnlyHint: Boolean(t.readOnly), destructiveHint: false, openWorldHint: false },
        })),
      });
    case "tools/call": {
      const name = String(msg.params?.name ?? "");
      const tool = TOOLS.find((t) => t.name === name);
      if (!tool) return failure(msg.id, -32602, `Unknown tool: ${name}`);
      const parsed = tool.input.safeParse(msg.params?.arguments ?? {});
      if (!parsed.success) return result(msg.id, { isError: true, content: [{ type: "text", text: `Invalid arguments: ${parsed.error.message.slice(0, 800)}` }] });
      try {
        /* In this person's own CRM (an agency's, or Genesis's): lib/crm/request-workspace. */
        const out = await inWorkspace(viewer.ws, () => tool.run(viewer, parsed.data as never));
        const structured = out && typeof out === "object" && !Array.isArray(out) ? (out as Record<string, unknown>) : { result: out };
        return result(msg.id, { content: [{ type: "text", text: JSON.stringify(out, null, 1) }], structuredContent: structured });
      } catch (error) {
        return result(msg.id, { isError: true, content: [{ type: "text", text: (error as Error).message.slice(0, 600) }] });
      }
    }
    default:
      return failure(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}

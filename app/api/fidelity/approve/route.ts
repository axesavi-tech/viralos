import { ctx, route, json, requireWrite, HttpError } from "@/lib/ctx";
import { approvalGate } from "@/lib/fidelity";
import { assetPath, latestReport, logEvent } from "@/lib/fidelity/server";
export const dynamic = "force-dynamic";
const APPROVERS = ["owner", "admin", "brand_manager", "marketing_manager", "approver"];

/** Approve an asset. The product check decides: pass approves, review approves with a flag, reject is blocked unless an
 *  owner/admin overrides with a written reason. The database enforces the same rule (vx_approvals policy). */
export const POST = route(async (req: Request) => {
  const c = await ctx(req); requireWrite(c);
  if (!APPROVERS.includes(c.role)) throw new HttpError(403, "Your role cannot approve content.", "forbidden");
  const b = await req.json();
  const urls: string[] = (Array.isArray(b.assets) ? b.assets : [b.asset]).filter(Boolean).map(String).slice(0, 10);
  if (!urls.length) throw new HttpError(400, "Missing asset");
  const out: { asset: string; verdict: string | null; score: number | null; flagged: boolean; note: string }[] = [];
  for (const url of urls) {
    const rep = await latestReport(c, url);
    const gate = approvalGate(rep, { role: c.role, override: b.override });
    if (!gate.ok) throw new HttpError(409, gate.note, "fidelity_blocked");
    const overridden = rep?.verdict === "reject";
    const r = await c.sb.from("vx_approvals").insert({ workspace_id: c.ws, asset_path: assetPath(url) || url.slice(0, 400), item_id: b.itemId ? String(b.itemId).slice(0, 200) : null,
      fidelity_id: rep?.id || null, verdict: rep?.verdict || null, edited: !!b.edited, override_reason: overridden ? String(b.override).trim().slice(0, 300) : null, approved_by: c.user.id });
    if (r.error) throw new HttpError(403, "This approval was refused: " + r.error.message, "forbidden");
    out.push({ asset: url, verdict: rep?.verdict || null, score: rep?.score ?? null, flagged: gate.flagged, note: gate.note });
  }
  await logEvent(c, "asset_approved", { count: out.length, edited: !!b.edited, flagged: out.some((o) => o.flagged) });
  return json({ ok: true, approvals: out });
});

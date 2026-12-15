import { ctx, route, json, requireWrite, HttpError } from "@/lib/ctx";
import { getVenture, loadState, planFor, spentInr } from "@/lib/venture/store";
import { view } from "@/lib/venture/view";
export const dynamic = "force-dynamic";
type P = { params: Promise<{ id: string }> };

export const GET = route(async (req: Request, { params }: P) => {
  const c = await ctx(req); const { id } = await params;
  const v = await getVenture(c, id);
  const [state, ent, spent] = await Promise.all([loadState(c, id), planFor(c, v), spentInr(c, id)]);
  const pass = v.pass_id ? (await c.sb.from("vx_venture_passes").select("expires_at").eq("id", v.pass_id).maybeSingle()).data : null;
  return json(view(state, ent, spent, { status: v.status, pass, decisions: state.raw.decisions }));
});
export const PATCH = route(async (req: Request, { params }: P) => {
  const c = await ctx(req); requireWrite(c); const { id } = await params;
  await getVenture(c, id);
  const b = await req.json().catch(() => ({}));
  const patch: Record<string, string> = {};
  if (typeof b.name === "string") { const n = b.name.trim().slice(0, 80); if (!n) throw new HttpError(400, "Name cannot be empty."); patch.name = n; }
  if (["active", "paused", "killed"].includes(b.status)) patch.status = b.status;
  if (!Object.keys(patch).length) throw new HttpError(400, "Nothing to change.");
  const { error } = await c.sb.from("vx_ventures").update(patch).eq("id", id);
  if (error) throw new HttpError(400, error.message);
  return json({ ok: true });
});

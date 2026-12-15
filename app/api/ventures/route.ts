import { ctx, route, json, requireWrite } from "@/lib/ctx";
import { createVenture } from "@/lib/venture/store";
import { STAGE_NAMES } from "@/lib/venture/core";
export const dynamic = "force-dynamic";

/* Release 1: the founder's ventures (one per idea or brand). */
export const GET = route(async (req: Request) => {
  const c = await ctx(req);
  const { data } = await c.sb.from("vx_ventures").select("id,name,language,stage,status,pass_id,updated_at").eq("workspace_id", c.ws).order("updated_at", { ascending: false });
  const { data: passes } = await c.sb.from("vx_venture_passes").select("id,venture_id,expires_at").eq("workspace_id", c.ws);
  return json({
    ventures: (data || []).map((v: any) => ({ ...v, stageName: STAGE_NAMES[v.stage as keyof typeof STAGE_NAMES], pass: (passes || []).find((p: any) => p.id === v.pass_id) || null })),
    unusedPasses: (passes || []).filter((p: any) => !p.venture_id).length,
  });
});
export const POST = route(async (req: Request) => {
  const c = await ctx(req); requireWrite(c);
  const b = await req.json().catch(() => ({}));
  return json({ venture: await createVenture(c, b.name, b.language) }, 201);
});

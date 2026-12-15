import { ctx, route, json, requireWrite } from "@/lib/ctx";
import { addEvidence } from "@/lib/venture/store";
export const dynamic = "force-dynamic";
/* The founder logs desk research, a synthetic answer, or notes of a real conversation against an assumption. */
export const POST = route(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const c = await ctx(req); requireWrite(c); const { id } = await params;
  const b = await req.json().catch(() => ({}));
  return json(await addEvidence(c, id, { assumption_id: b.assumptionId || null, level: b.level, direction: b.direction, strength: b.strength, note: b.note, person: b.person }));
});

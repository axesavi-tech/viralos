import { ctx, route, json, requireWrite } from "@/lib/ctx";
import { chooseConcept } from "@/lib/venture/store";
export const dynamic = "force-dynamic";
/* Ideate: the founder picks one concept and says why. It becomes a draft that the critic then argues against. */
export const POST = route(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const c = await ctx(req); requireWrite(c); const { id } = await params;
  const b = await req.json().catch(() => ({}));
  return json(await chooseConcept(c, id, String(b.conceptsId || ""), String(b.name || ""), String(b.reason || "")));
});

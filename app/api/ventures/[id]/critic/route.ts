import { ctx, route, json, requireWrite } from "@/lib/ctx";
import { critique } from "@/lib/venture/store";
export const dynamic = "force-dynamic"; export const maxDuration = 30;
/* The critic's case against a draft, before the founder locks it. */
export const POST = route(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const c = await ctx(req); requireWrite(c); const { id } = await params;
  const b = await req.json().catch(() => ({}));
  return json(await critique(c, id, String(b.artifactId || "")));
});

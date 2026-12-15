import { ctx, route, json, requireWrite } from "@/lib/ctx";
import { lock } from "@/lib/venture/store";
export const dynamic = "force-dynamic";
/* The founder's decision: accept a draft (or their edit of it), with a reason. */
export const POST = route(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const c = await ctx(req); requireWrite(c); const { id } = await params;
  const b = await req.json().catch(() => ({}));
  return json(await lock(c, id, String(b.artifactId || ""), { edited: b.edited, reason: b.reason }));
});

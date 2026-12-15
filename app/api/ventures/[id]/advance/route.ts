import { ctx, route, json, requireWrite } from "@/lib/ctx";
import { advance } from "@/lib/venture/store";
export const dynamic = "force-dynamic";
/* Next stage, only when this stage's exit test passes. */
export const POST = route(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const c = await ctx(req); requireWrite(c); const { id } = await params;
  return json(await advance(c, id));
});

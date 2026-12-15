import { ctx, route, json, requireWrite } from "@/lib/ctx";
import { runStep } from "@/lib/venture/store";
export const dynamic = "force-dynamic"; export const maxDuration = 60;
/* Draft one artifact with the routed model. The founder reviews it; nothing is locked here. */
export const POST = route(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const c = await ctx(req); requireWrite(c); const { id } = await params;
  const b = await req.json().catch(() => ({}));
  const input: Record<string, any> = {};
  for (const k of ["idea", "context", "focus", "language", "constraints", "origin", "tone"]) if (typeof b.input?.[k] === "string") input[k] = b.input[k].slice(0, 3000);
  return json(await runStep(c, id, String(b.step || ""), input));
});

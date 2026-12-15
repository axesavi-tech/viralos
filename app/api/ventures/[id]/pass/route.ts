import { ctx, route, json, requireWrite, HttpError } from "@/lib/ctx";
import { getVenture } from "@/lib/venture/store";
export const dynamic = "force-dynamic";
/* Attach one unused Idea Pass to this venture: every stage for 45 days. */
export const POST = route(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const c = await ctx(req); requireWrite(c); const { id } = await params;
  await getVenture(c, id);
  const r = await c.sb.rpc("vx_use_pass", { v: id });
  if (r.error) throw new HttpError(/no_pass/.test(r.error.message) ? 402 : 400, /no_pass/.test(r.error.message) ? "You have no unused Idea Pass. Buy one in Billing (₹1,999)." : r.error.message, /no_pass/.test(r.error.message) ? "upgrade" : "error");
  return json(r.data);
});

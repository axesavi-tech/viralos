import { ctx, route, json, requireWrite, HttpError } from "@/lib/ctx";
import { checkAndRecord, latestReport } from "@/lib/fidelity/server";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

/** Product-True check of one AI image against the seller's product photo. Free: it protects the customer's buyers. */
export const POST = route(async (req: Request) => {
  const c = await ctx(req); requireWrite(c);
  const b = await req.json();
  if (!b.original || !b.generated) throw new HttpError(400, "Send the product photo (original) and the AI image (generated).");
  // free, but not unlimited: the vision check costs real money, so a workspace gets 200 checks an hour
  const since = new Date(Date.now() - 3_600_000).toISOString();
  const { count } = await c.sb.from("vx_fidelity").select("id", { count: "exact", head: true }).eq("workspace_id", c.ws).gte("created_at", since);
  if ((count || 0) >= 200) throw new HttpError(429, "That is a lot of checks in one hour. Try again shortly.", "rate_limited");
  return json({ report: await checkAndRecord(c, String(b.original), String(b.generated)) });
});

/** The latest report for an asset, for the side-by-side view. */
export const GET = route(async (req: Request) => {
  const c = await ctx(req);
  const asset = new URL(req.url).searchParams.get("asset");
  if (!asset) throw new HttpError(400, "Missing asset");
  return json({ report: await latestReport(c, asset) });
});

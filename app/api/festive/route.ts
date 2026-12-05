import { ctx, route, json, HttpError } from "@/lib/ctx";
import { plan, MOMENTS, type Category, type Region } from "@/lib/festive";
import { logEvent } from "@/lib/fidelity/server";
export const dynamic = "force-dynamic";
const CATS: Category[] = ["saree", "ethnicwear", "jewellery", "home", "craft", "beauty", "food", "general"];

/** A festive & wedding-season content calendar for the brand. Free: it is data and rules, no AI. */
export const GET = route(async (req: Request) => {
  const c = await ctx(req);
  const q = new URL(req.url).searchParams;
  const list = (k: string) => (q.get(k) || "").split(",").map((s) => s.trim()).filter(Boolean);
  const categories = list("categories").filter((x): x is Category => CATS.includes(x as Category));
  const regions = list("regions").map((r) => r.toUpperCase()).filter((r) => /^[A-Z]{2}$/.test(r)) as Region[];
  const today = new Date().toISOString().slice(0, 10);
  try {
    const p = plan({ categories, regions, from: q.get("from") || today, to: q.get("to") || new Date(Date.now() + 120 * 86_400_000).toISOString().slice(0, 10),
      shipDays: Number(q.get("shipDays")) || undefined, perDay: Number(q.get("perDay")) || undefined, weddings: q.get("weddings") !== "0" });
    await logEvent(c, "festive_planned", { moments: p.moments.length, entries: p.entries.length, regions: regions.join(",").slice(0, 60) });
    return json(p);
  } catch (e) { throw new HttpError(400, (e as Error).message); }
});

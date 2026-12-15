import { ctx, route, json, requireWrite, requireManage, HttpError } from "@/lib/ctx";
import { summarise, memoryPrompt, validSignal, type Signal } from "@/lib/brandMemory";
import { logEvent } from "@/lib/fidelity/server";
export const dynamic = "force-dynamic";
const BRAND = /^[A-Za-z0-9_.:-]{1,120}$/;

async function loadProfile(c: Awaited<ReturnType<typeof ctx>>, brand: string) {
  const { data } = await c.sb.from("vx_brand_memory").select("id,kind,facet,value,note,created_at").eq("workspace_id", c.ws).eq("brand_id", brand).order("created_at", { ascending: false }).limit(500);
  return { rows: (data || []) as (Signal & { id: number })[], profile: summarise((data || []) as Signal[]) };
}

/** What Kathavi has learned about a brand, and the exact text it adds to prompts. */
export const GET = route(async (req: Request) => {
  const c = await ctx(req);
  const brand = new URL(req.url).searchParams.get("brand") || "";
  if (!BRAND.test(brand)) throw new HttpError(400, "Missing brand");
  const { rows, profile } = await loadProfile(c, brand);
  return json({ profile, prompt: memoryPrompt(profile), recent: rows.slice(0, 30) });
});

/** Record one or more signals: {brand, signals:[{kind, facet, value, note}]}. */
export const POST = route(async (req: Request) => {
  const c = await ctx(req); requireWrite(c);
  const b = await req.json();
  if (!BRAND.test(b.brand || "")) throw new HttpError(400, "Missing brand");
  const list = (Array.isArray(b.signals) ? b.signals : [b]).slice(0, 20);
  if (!list.length || !list.every(validSignal)) throw new HttpError(400, "Each signal needs a kind (approve, edit, reject, prefer, avoid), a facet and a value.");
  const rows = list.map((s: any) => ({ workspace_id: c.ws, brand_id: b.brand, kind: s.kind, facet: s.facet, value: s.value.trim(), note: s.note?.trim() || null, created_by: c.user.id }));
  const r = await c.sb.from("vx_brand_memory").insert(rows);
  if (r.error) throw new Error(r.error.message);
  await logEvent(c, "memory_signal", { count: rows.length, kinds: [...new Set(rows.map((x: any) => x.kind))] });
  return json({ ok: true, saved: rows.length });
});

/** Forget one signal (owners and admins). */
export const DELETE = route(async (req: Request) => {
  const c = await ctx(req); requireManage(c);
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, "Missing id");
  await c.sb.from("vx_brand_memory").delete().eq("workspace_id", c.ws).eq("id", id);
  return json({ ok: true });
});

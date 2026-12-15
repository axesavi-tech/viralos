import { ctx, route, json, requireWrite, HttpError } from "@/lib/ctx";
import { charge, refund, settings } from "@/lib/credits";
import { complete } from "@/lib/anthropic";
import { isLang, LANGUAGES, type LangCode } from "@/lib/lang";
import { transcreate } from "@/lib/transcreate";
import { summarise, memoryPrompt, type Signal } from "@/lib/brandMemory";
import { logEvent } from "@/lib/fidelity/server";
export const maxDuration = 120;

/* Release 2 "Bharat Voice": one post, nine Indian languages. Transcreated (not translated), script-checked, brand names
   kept verbatim, one corrected retry per language. Charged per language delivered; nothing is charged for a language
   that could not be made right. */
export const POST = route(async (req: Request) => {
  const c = await ctx(req); requireWrite(c);
  const b = await req.json();
  const to: LangCode[] = [...new Set<string>(Array.isArray(b.to) ? b.to : [])].filter(isLang).filter((l) => l !== b.from) as LangCode[];
  if (!to.length || to.length > 10) throw new HttpError(400, "Pick one or more languages.");
  const from: LangCode = isLang(b.from) ? b.from : "en";
  const src = b.source || {};
  const source = { headline: String(src.headline || "").slice(0, 300), caption: String(src.caption || "").slice(0, 2200), cta: String(src.cta || "").slice(0, 60), hashtags: (Array.isArray(src.hashtags) ? src.hashtags : []).map(String).slice(0, 30) };
  if (!source.caption && !source.headline) throw new HttpError(400, "Write the post first, then choose languages.");
  const brand = String(b.brand || "the brand").slice(0, 80);
  const keep = [...new Set<string>([brand, ...(Array.isArray(b.keep) ? b.keep : [])].map((k) => String(k).trim()).filter((k) => k.length >= 2 && k.length <= 60))].slice(0, 12);
  const s = await settings(c), model = s.providers.text_model || "claude-sonnet-5-5";
  let system: string | undefined;
  if (/^[A-Za-z0-9_.:-]{1,120}$/.test(b.brandId || "")) {
    const { data } = await c.sb.from("vx_brand_memory").select("kind,facet,value,note,created_at").eq("workspace_id", c.ws).eq("brand_id", b.brandId).order("created_at", { ascending: false }).limit(500);
    system = memoryPrompt(summarise((data || []) as Signal[])) || undefined;
  }
  // one charge per language, so a language that cannot be made right is refunded on its own
  const charges: Record<string, Awaited<ReturnType<typeof charge>>> = {};
  try { for (const l of to) charges[l] = await charge(c, "transcreate", 1, { language: l }); }
  catch (e) { for (const ch of Object.values(charges)) await refund(c, ch.ref); throw e; }
  let results;
  try {
    results = await transcreate({ source, from, to, brand, keep, tone: String(b.tone || "").slice(0, 200) || undefined, occasion: String(b.occasion || "").slice(0, 80) || undefined, product: String(b.product || "").slice(0, 200) || undefined },
      async (prompt, timeoutMs) => (await complete(model, [{ role: "user", content: prompt }], { maxTokens: 2500, system, timeoutMs })).text);
  } catch (e) { for (const ch of Object.values(charges)) await refund(c, ch.ref); throw e; }
  const delivered = results.filter((r) => r.copy && !r.problems.length);
  for (const r of results) if (!(r.copy && !r.problems.length)) await refund(c, charges[r.language].ref);
  for (const r of delivered) await logEvent(c, "copy_generated", { language: r.language, attempts: r.attempts });
  const spent = delivered.reduce((n, r) => n + charges[r.language].amount, 0);
  return json({
    results: results.map((r) => ({ ...r, name: LANGUAGES[r.language].name, native: LANGUAGES[r.language].native, ok: !!r.copy && !r.problems.length })),
    credits: spent,
    note: delivered.length === to.length ? "" : `${to.length - delivered.length} language(s) need a look: each is shown with what to fix.${delivered.length ? "" : " You were not charged."}`,
  });
});

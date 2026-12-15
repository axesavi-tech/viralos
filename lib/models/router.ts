/* Model router: the best model for each task, a fallback for every task, a time budget that fits the ~30 s hosting
   limit, a rupee cost on every call, and per-venture cost caps that hold the 3x margin. Pure: providers are injected,
   so tests run on a fake provider and admins can re-point any task in vx_settings.router without a deploy. */

export type Provider = "anthropic" | "openai" | "sarvam" | "fake";
export type Target = { provider: Provider; model: string };
export type Route = { primary: Target; fallback: Target | null; timeoutMs: number; json: boolean; note: string };

export const ROUTES: Record<string, Route> = {
  spark_draft:       { primary: { provider: "anthropic", model: "claude-sonnet-5-5" }, fallback: { provider: "openai", model: "gpt-5" }, timeoutMs: 22000, json: true, note: "guided drafting" },
  guide_write:       { primary: { provider: "anthropic", model: "claude-sonnet-5-5" }, fallback: { provider: "sarvam", model: "sarvam-105b" }, timeoutMs: 22000, json: true, note: "customer-facing questions in the customer's language" },
  interview_analyse: { primary: { provider: "anthropic", model: "claude-sonnet-5-5" }, fallback: { provider: "openai", model: "gpt-5" }, timeoutMs: 24000, json: true, note: "clustering quotes into needs" },
  define_draft:      { primary: { provider: "anthropic", model: "claude-opus-5-5" }, fallback: { provider: "anthropic", model: "claude-sonnet-5-5" }, timeoutMs: 18000, json: true, note: "deepest reasoning, at a decision point" },
  ideate_draft:      { primary: { provider: "anthropic", model: "claude-sonnet-5-5" }, fallback: { provider: "openai", model: "gpt-5" }, timeoutMs: 24000, json: true, note: "divergent concepts" },
  story_draft:       { primary: { provider: "anthropic", model: "claude-sonnet-5-5" }, fallback: { provider: "openai", model: "gpt-5" }, timeoutMs: 24000, json: true, note: "storytelling" },
  critic:            { primary: { provider: "anthropic", model: "claude-opus-5-5" }, fallback: { provider: "anthropic", model: "claude-sonnet-5-5" }, timeoutMs: 15000, json: true, note: "the case against, before a lock" },
  quick_tag:         { primary: { provider: "anthropic", model: "claude-haiku-5-5" }, fallback: { provider: "sarvam", model: "sarvam-105b" }, timeoutMs: 10000, json: true, note: "cheap tagging and extraction" },
  indic_chat:        { primary: { provider: "sarvam", model: "sarvam-105b" }, fallback: { provider: "anthropic", model: "claude-sonnet-5-5" }, timeoutMs: 20000, json: false, note: "conversation in Indian languages" },
};

/** Rupees per million tokens (input, output). Approximate list prices at ₹94 to the dollar; Sarvam's from its docs.
 *  Admins override them in vx_settings.router.prices when providers change prices. */
export const PRICES: Record<string, [number, number]> = {
  "claude-opus-5-5": [470, 2350], "claude-sonnet-5-5": [282, 1410], "claude-haiku-5-5": [94, 470],
  "gpt-5": [118, 940], "sarvam-105b": [10, 25], "fake": [282, 1410],
};
/** Speech to text, rupees per minute of audio (approximate; confirm on Sarvam's pricing page). */
export const STT_INR_PER_MIN = 0.5;
export const costInr = (model: string, tin: number, tout: number, prices = PRICES) => {
  const [a, b] = prices[model] ?? [500, 2500]; // unknown model: price it high so caps stay safe
  return Math.round(((tin * a + tout * b) / 1e6) * 1000) / 1000;
};

export type GenReq = { system?: string; prompt: string; maxTokens: number; timeoutMs: number; json: boolean };
export type GenRes = { text: string; tokensIn: number; tokensOut: number; truncated?: boolean };
export type Generate = (t: Target, r: GenReq) => Promise<GenRes>;
export type Call = { task: string; provider: Provider; model: string; tokensIn: number; tokensOut: number; seconds: number; costInr: number; ok: boolean; error?: string };

export function parseJson(t: string) {
  const s = t.replace(/```(?:json)?/g, "");
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b < a) throw new Error("no JSON in the answer");
  return JSON.parse(s.slice(a, b + 1));
}

/** Worst case for one call (all input and output tokens used), so a cap is checked before money is spent. */
export const worstCase = (t: Target, promptChars: number, maxTokens: number, prices = PRICES) => costInr(t.model, Math.ceil(promptChars / 3), maxTokens, prices);

export type RunOpts = {
  task: string; system?: string; prompt: string; maxTokens: number;
  validate?: (o: any) => { value: any; problems: string[] };
  budgetMs?: number; spentInr?: number; capInr?: number;
  routes?: Record<string, Route>; prices?: Record<string, [number, number]>; now?: () => number;
};
export type RunResult = { value: any; problems: string[]; calls: Call[]; model: string | null };

export class CapError extends Error { code = "cost_cap"; constructor(public capInr: number) { super(`This venture has reached its AI budget for the plan (₹${capInr}). Upgrade or buy an Idea Pass to continue.`); } }

/** Run a task: primary model, one corrective retry when the answer fails validation, then the fallback model;
 *  never past the time budget or the venture's cost cap. */
export async function run(gen: Generate, o: RunOpts): Promise<RunResult> {
  const routes = o.routes || ROUTES, prices = o.prices || PRICES, now = o.now || Date.now;
  const r = routes[o.task]; if (!r) throw new Error(`unknown task ${o.task}`);
  const start = now(), budget = o.budgetMs ?? 26000;
  let spent = o.spentInr ?? 0; const cap = o.capInr ?? Infinity;
  const calls: Call[] = [];
  let last: { value: any; problems: string[]; model: string } | null = null;
  const targets = [r.primary, ...(r.fallback ? [r.fallback] : [])];
  for (let ti = 0; ti < targets.length; ti++) {
    const t = targets[ti];
    let prompt = o.prompt; let maxTokens = o.maxTokens;
    for (let attempt = 0; attempt < 2; attempt++) {
      const left = budget - (now() - start);
      const timeoutMs = Math.min(r.timeoutMs, left - 1000);
      if (timeoutMs < 5000) return finish();
      if (spent + worstCase(t, (o.system?.length || 0) + prompt.length, maxTokens, prices) > cap) { if (!calls.length) throw new CapError(cap); return finish(); }
      const t0 = now();
      try {
        const res = await gen(t, { system: o.system, prompt, maxTokens, timeoutMs, json: r.json });
        const c = costInr(t.model, res.tokensIn, res.tokensOut, prices); spent += c;
        calls.push({ task: o.task, provider: t.provider, model: t.model, tokensIn: res.tokensIn, tokensOut: res.tokensOut, seconds: (now() - t0) / 1000, costInr: c, ok: true });
        if (!r.json) return { value: res.text, problems: [], calls, model: t.model };
        let obj: any; try { obj = parseJson(res.text); } catch (e: any) {
          const why = res.truncated ? "the answer was cut off at the length limit" : !res.text.trim() ? "the answer was empty" : `not valid JSON (${e.message})`;
          calls[calls.length - 1].error = "unusable: " + why;
          if (!last || !(last as any).value) last = { value: null, problems: [why], model: t.model };
          if (res.truncated) { maxTokens = Math.min(4000, Math.round(maxTokens * 1.8)); prompt = o.prompt + "\n\nBe concise: your last answer was too long and was cut off. Shorter sentences, same JSON shape."; }
          else prompt = o.prompt + `\n\nYour last answer was ${why}. Return only the JSON object.`;
          continue;
        }
        const v = o.validate ? o.validate(obj) : { value: obj, problems: [] };
        last = { ...v, model: t.model };
        if (!v.problems.length) return { value: v.value, problems: [], calls, model: t.model };
        prompt = o.prompt + `\n\nYour last answer had these problems; fix every one and return the whole JSON again:\n- ${v.problems.join("\n- ")}`;
      } catch (e: any) {
        calls[calls.length] = { task: o.task, provider: t.provider, model: t.model, tokensIn: 0, tokensOut: 0, seconds: (now() - t0) / 1000, costInr: 0, ok: false, error: String(e?.message || e).slice(0, 300) };
        break; // provider failure: go to the fallback model
      }
    }
  }
  return finish();
  function finish(): RunResult {
    if (last && last.value) return { value: last.value, problems: last.problems, calls, model: last.model };
    const err: any = new Error(calls.some((c) => !c.ok) ? "The AI services did not answer in time. You were not charged; try again." : "The AI could not produce a usable answer. Try again or add more detail.");
    err.code = "ai_failed"; err.calls = calls; throw err;
  }
}

/** Merge admin overrides from vx_settings.router: {"routes":{"critic":{"primary":{...}}},"prices":{...}}. */
export function withOverrides(over: any) {
  const routes: Record<string, Route> = JSON.parse(JSON.stringify(ROUTES));
  const ok = (t: any): t is Target => t && ["anthropic", "openai", "sarvam"].includes(t.provider) && /^[A-Za-z0-9._:-]{2,80}$/.test(t.model || "");
  for (const [k, v] of Object.entries<any>(over?.routes || {})) if (routes[k]) {
    if (ok(v?.primary)) routes[k].primary = { provider: v.primary.provider, model: v.primary.model };
    if (v?.fallback === null) routes[k].fallback = null; else if (ok(v?.fallback)) routes[k].fallback = { provider: v.fallback.provider, model: v.fallback.model };
    if (Number(v?.timeoutMs) >= 5000 && Number(v?.timeoutMs) <= 25000) routes[k].timeoutMs = Number(v.timeoutMs);
  }
  const prices = { ...PRICES };
  for (const [m, p] of Object.entries<any>(over?.prices || {})) if (Array.isArray(p) && p.length === 2 && p.every((x) => Number.isFinite(+x) && +x >= 0)) prices[m] = [+p[0], +p[1]];
  return { routes, prices };
}

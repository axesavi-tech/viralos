import "server-only";
import { complete } from "@/lib/anthropic";
import type { Generate, GenReq, Target } from "./router";

/* Provider adapters behind the router. Each returns text plus token counts so every call is priced. */

async function post(url: string, headers: Record<string, string>, body: any, timeoutMs: number) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal: ctl.signal, cache: "no-store" });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.error?.message || j?.message || `${new URL(url).host} returned ${r.status}`);
    return j;
  } catch (e: any) { throw new Error(e?.name === "AbortError" ? "timed out" : String(e?.message || e)); }
  finally { clearTimeout(t); }
}

async function anthropic(t: Target, r: GenReq) {
  const res = await complete(t.model, [{ role: "user", content: r.prompt }], { maxTokens: r.maxTokens, system: r.system, timeoutMs: r.timeoutMs });
  return { text: res.text, tokensIn: res.usage?.input_tokens || 0, tokensOut: res.usage?.output_tokens || 0, truncated: !!res.truncated };
}

async function openai(t: Target, r: GenReq) {
  if (!process.env.OPENAI_API_KEY) throw new Error("OpenAI is not configured");
  const j = await post("https://api.openai.com/v1/responses", { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    { model: t.model, instructions: r.system, input: r.prompt, max_output_tokens: r.maxTokens, ...(r.json ? { text: { format: { type: "json_object" } } } : {}) }, r.timeoutMs);
  const text = (j.output || []).flatMap((o: any) => (o.type === "message" ? o.content || [] : [])).filter((c: any) => c.type === "output_text").map((c: any) => c.text).join("");
  return { text, tokensIn: j.usage?.input_tokens || 0, tokensOut: j.usage?.output_tokens || 0, truncated: j.status === "incomplete" };
}

/** Sarvam chat (OpenAI-compatible). Auth header api-subscription-key. */
async function sarvam(t: Target, r: GenReq) {
  const key = process.env.SARVAM_API_KEY; if (!key) throw new Error("Sarvam is not configured");
  const messages = [...(r.system ? [{ role: "system", content: r.system }] : []), { role: "user", content: r.prompt }];
  const j = await post("https://api.sarvam.ai/v1/chat/completions", { "api-subscription-key": key }, { model: t.model, messages, max_tokens: r.maxTokens, temperature: 0.4 }, r.timeoutMs);
  return { text: j.choices?.[0]?.message?.content || "", tokensIn: j.usage?.prompt_tokens || 0, tokensOut: j.usage?.completion_tokens || 0, truncated: j.choices?.[0]?.finish_reason === "length" };
}

export const generate: Generate = async (t, r) => {
  if (t.provider === "anthropic") return anthropic(t, r);
  if (t.provider === "openai") return openai(t, r);
  if (t.provider === "sarvam") return sarvam(t, r);
  throw new Error(`provider ${t.provider} is not available`);
};

/** Speech to text: one answer of up to 30 seconds (Sarvam's synchronous limit), auto-detecting the language. */
export async function transcribe(audio: Blob, languageHint: string | null, timeoutMs = 20000) {
  const key = process.env.SARVAM_API_KEY; if (!key) throw new Error("Voice answers need Sarvam (SARVAM_API_KEY missing).");
  const f = new FormData();
  f.append("file", audio, "answer" + (audio.type.includes("ogg") ? ".ogg" : audio.type.includes("mp4") ? ".m4a" : ".webm"));
  f.append("model", process.env.SARVAM_STT_MODEL || "saaras:v4");
  f.append("mode", "transcribe");
  f.append("language_code", languageHint || "unknown");
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch("https://api.sarvam.ai/speech-to-text", { method: "POST", headers: { "api-subscription-key": key }, body: f, signal: ctl.signal, cache: "no-store" });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.error?.message || j?.message || `speech service returned ${r.status}`);
    return { transcript: String(j.transcript || ""), language: j.language_code ? String(j.language_code) : null };
  } catch (e: any) { throw new Error(e?.name === "AbortError" ? "The voice note took too long to transcribe. Try a shorter answer." : String(e?.message || e)); }
  finally { clearTimeout(tm); }
}

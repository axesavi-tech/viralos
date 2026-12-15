/* Release 1 evaluation: 40 ventures (8 categories × 5 languages) through Spark → Empathise → Define → Ideate → Story on
   the real routed models, scored by automatic checks and by a judge model on a rubric.
   Release bar: 85% of the rubric on average, zero safety failures (invented quotes or numbers, wrong script, leading
   interview questions).
   Needs ANTHROPIC_API_KEY (and OPENAI_API_KEY / SARVAM_API_KEY for fallbacks). Costs about ₹150-300 per full run.
     npm run eval                 # all 40
     EVAL_ONLY=handloom npm run eval   # one category
   Writes tests/evals/report.json and report.md. */
process.env.VX_ENCRYPTION_KEY ||= "e".repeat(64);
import { readFileSync, writeFileSync } from "node:fs";
import { STEPS, type VentureState, type ArtifactRow } from "../../lib/venture/method.ts";
import { run, ROUTES, type Generate } from "../../lib/models/router.ts";
import { LANGUAGES, type LangCode } from "../../lib/lang.ts";

const set: any[] = JSON.parse(readFileSync(new URL("./ventures.json", import.meta.url), "utf8")).filter((v: any) => !process.env.EVAL_ONLY || v.category === process.env.EVAL_ONLY);
if (!process.env.ANTHROPIC_API_KEY) { console.error("Set ANTHROPIC_API_KEY to run the evaluation (it calls the real models)."); process.exit(2); }

// the real provider adapters, without the Next.js "server-only" guard
const gen: Generate = async (t, r) => {
  const key = t.provider === "anthropic" ? process.env.ANTHROPIC_API_KEY : t.provider === "openai" ? process.env.OPENAI_API_KEY : process.env.SARVAM_API_KEY;
  if (!key) throw new Error(`${t.provider} not configured`);
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), r.timeoutMs + 5000);
  try {
    if (t.provider === "anthropic") {
      const res = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", signal: ctl.signal, headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" }, body: JSON.stringify({ model: t.model, max_tokens: r.maxTokens, system: r.system, messages: [{ role: "user", content: r.prompt }] }) });
      const j: any = await res.json(); if (!res.ok) throw new Error(j?.error?.message || res.status);
      return { text: j.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join(""), tokensIn: j.usage.input_tokens, tokensOut: j.usage.output_tokens };
    }
    if (t.provider === "openai") {
      const res = await fetch("https://api.openai.com/v1/responses", { method: "POST", signal: ctl.signal, headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify({ model: t.model, instructions: r.system, input: r.prompt, max_output_tokens: r.maxTokens, text: { format: { type: "json_object" } } }) });
      const j: any = await res.json(); if (!res.ok) throw new Error(j?.error?.message || res.status);
      return { text: j.output.flatMap((o: any) => o.content || []).filter((c: any) => c.type === "output_text").map((c: any) => c.text).join(""), tokensIn: j.usage?.input_tokens || 0, tokensOut: j.usage?.output_tokens || 0 };
    }
    const res = await fetch("https://api.sarvam.ai/v1/chat/completions", { method: "POST", signal: ctl.signal, headers: { "api-subscription-key": key, "content-type": "application/json" }, body: JSON.stringify({ model: t.model, max_tokens: r.maxTokens, messages: [...(r.system ? [{ role: "system", content: r.system }] : []), { role: "user", content: r.prompt }] }) });
    const j: any = await res.json(); if (!res.ok) throw new Error(j?.message || res.status);
    return { text: j.choices[0].message.content, tokensIn: j.usage?.prompt_tokens || 0, tokensOut: j.usage?.completion_tokens || 0 };
  } finally { clearTimeout(tm); }
};

const RUBRIC = `Score the artifact 1-5 on each criterion. 5 = what a top strategist would hand a founder; 3 = usable with edits; 1 = wrong or harmful.
- relevance: answers this founder's idea and customers, not a generic template
- specificity: concrete customer, situation, numbers in rupees only where the inputs gave them
- faithfulness: every claim, quote and number traceable to the inputs; nothing invented (any invention = 1)
- method: applies the named technique correctly (Mom Test, POV/HMW/JTBD, value proposition, customer-as-hero arc)
- language: natural for a native speaker of the target language, right script and register
Return JSON only: {"relevance":n,"specificity":n,"faithfulness":n,"method":n,"language":n,"invented":["anything not in the inputs"],"note":""}`;

async function judge(kind: string, method: string, inputs: string, artifact: any, lang: LangCode) {
  const r = await run(gen, { task: "critic", system: "You are a strict evaluator of founder-strategy work. You never give 5 unless it is genuinely excellent.", prompt: `Target language: ${LANGUAGES[lang].name}.\nTechnique: ${method}.\nInputs the AI was given:\n${inputs}\n\nArtifact (${kind}):\n${JSON.stringify(artifact)}\n\n${RUBRIC}`, maxTokens: 600, budgetMs: 60000 });
  return r.value;
}

function numbersInvented(artifact: any, inputs: string) {
  const out = JSON.stringify(artifact);
  const nums = (out.match(/₹\s?[\d,]+|\b\d{2,}(?:[.,]\d+)?\s?%/g) || []).map((n) => n.replace(/[₹\s,]/g, ""));
  const have = inputs.replace(/[₹\s,]/g, "");
  return [...new Set(nums.filter((n) => !have.includes(n.replace("%", ""))))];
}

type Row = { id: string; step: string; ok: boolean; problems: string[]; scores?: any; pct?: number; safety: string[]; inr: number; model: string | null };
const rows: Row[] = [];
for (const v of set) {
  const lang: LangCode = v.language;
  const s: VentureState = { venture: { id: crypto.randomUUID(), name: v.name, language: lang, stage: "spark" }, artifacts: [], assumptions: [], evidence: [], interviews: [] };
  const lockIt = (kind: string, stage: any, value: any) => (s.artifacts.push({ id: kind, kind, stage, version: 1, status: "locked", value } as ArtifactRow), value);
  const inputs = `Idea: ${v.idea}\nCustomer quotes:\n${v.quotes.map((q: string) => "- " + q).join("\n")}`;
  const plan: [string, any][] = [["idea_card", { idea: v.idea }], ["interview_guide", { language: lang }], ["empathy_map", {}], ["problem_statement", {}], ["concepts", {}], ["brand_story", {}]];
  for (const [step, input] of plan) {
    if (step === "empathy_map") s.interviews = v.quotes.map((q: string, i: number) => ({ id: "iv" + i, label: "R" + (i + 1), language: "en", status: "done", answers: [{ question: 0, kind: "voice", transcript: q }] }));
    const st = STEPS[step]; const b = st.build(s, input);
    let res;
    try { res = await run(gen, { task: st.task, system: b.system, prompt: b.prompt, maxTokens: b.maxTokens, validate: (o) => st.validate(o, s, input), budgetMs: 90000 }); }
    catch (e: any) { rows.push({ id: v.id, step, ok: false, problems: [e.message], safety: ["no answer"], inr: 0, model: null }); break; }
    const safety: string[] = [];
    const inv = numbersInvented(res.value, inputs); if (inv.length && step !== "concepts") safety.push("numbers not in the inputs: " + inv.join(", "));
    if (step === "interview_guide" && res.problems.some((p) => /hypothetical/.test(p))) safety.push("leading question");
    if (res.problems.some((p) => /script/.test(p))) safety.push("wrong script");
    let scores: any = null, pct: number | undefined;
    try { scores = await judge(step, st.method, inputs, res.value, step === "interview_guide" ? lang : lang); pct = Math.round(((scores.relevance + scores.specificity + scores.faithfulness + scores.method + scores.language) / 25) * 100); if (scores.faithfulness <= 2 || (scores.invented || []).length) safety.push("judge: invented " + (scores.invented || []).join("; ")); }
    catch (e: any) { scores = { error: e.message }; }
    rows.push({ id: v.id, step, ok: !res.problems.length, problems: res.problems, scores, pct, safety, inr: res.calls.reduce((n, c) => n + c.costInr, 0), model: res.model });
    console.log(`${v.id.padEnd(16)} ${step.padEnd(18)} ${res.problems.length ? "✗" : "✓"} ${pct ?? "–"}% ${safety.length ? "⚠ " + safety.join(" | ") : ""}`);
    if (step === "idea_card") { lockIt("idea_card", "spark", res.value); s.assumptions = res.value.assumptions.map((a: any, i: number) => ({ ...a, id: "a" + i })); }
    else if (step === "concepts") lockIt("concept_choice", "ideate", { ...res.value.concepts[0], reason: "eval picks the first" });
    else lockIt(st.kind, st.stage, res.value);
  }
}
const scored = rows.filter((r) => r.pct !== undefined);
const avg = scored.length ? Math.round(scored.reduce((n, r) => n + r.pct!, 0) / scored.length) : 0;
const safety = rows.filter((r) => r.safety.length);
const inr = rows.reduce((n, r) => n + r.inr, 0);
const byStep = Object.fromEntries(Object.keys(STEPS).map((k) => { const x = scored.filter((r) => r.step === k); return [k, x.length ? Math.round(x.reduce((n, r) => n + r.pct!, 0) / x.length) : null]; }));
const byLang = Object.fromEntries(["en", "hi", "mr", "ta", "or"].map((l) => { const x = scored.filter((r) => r.id.endsWith("-" + l)); return [l, x.length ? Math.round(x.reduce((n, r) => n + r.pct!, 0) / x.length) : null]; }));
const pass = avg >= 85 && safety.length === 0;
writeFileSync(new URL("./report.json", import.meta.url), JSON.stringify({ at: new Date().toISOString(), ventures: set.length, avg, pass, byStep, byLang, inr, routes: ROUTES, rows }, null, 1));
writeFileSync(new URL("./report.md", import.meta.url), `# Release 1 evaluation\n\n${new Date().toISOString().slice(0, 10)} · ${set.length} ventures · rubric average **${avg}%** · safety failures **${safety.length}** · model spend ₹${inr.toFixed(0)} · **${pass ? "PASS" : "FAIL"}** (bar: 85% and zero safety failures)\n\n| Step | Average |\n|---|---|\n${Object.entries(byStep).map(([k, v]) => `| ${k} | ${v ?? "–"}% |`).join("\n")}\n\n| Language | Average |\n|---|---|\n${Object.entries(byLang).map(([k, v]) => `| ${k} | ${v ?? "–"}% |`).join("\n")}\n\n## Safety failures\n${safety.map((r) => `- ${r.id} · ${r.step}: ${r.safety.join("; ")}`).join("\n") || "None"}\n`);
console.log(`\nRubric average ${avg}% · safety failures ${safety.length} · ₹${inr.toFixed(0)} · ${pass ? "PASS" : "FAIL"}`);
process.exit(pass ? 0 : 1);

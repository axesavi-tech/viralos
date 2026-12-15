import "server-only";
import { HttpError, type Ctx } from "@/lib/ctx";
import { isLang, type LangCode } from "@/lib/lang";
import { logEvent } from "@/lib/fidelity/server";
import { settings } from "@/lib/credits";
import { run, withOverrides, type Call, type Generate } from "@/lib/models/router";
import { generate as liveGenerate } from "@/lib/models/providers";
import { entitlement, nextStage, R1_STAGES, isStage, CATEGORIES, type Stage, type Entitlement } from "./core";
import { STEPS, exitTest, criticPrompt, validateCritic, locked, type VentureState, type ArtifactRow } from "./method";
import { sealFor, tryOpen } from "./seal";

/* The venture store: loads a venture's state (opening sealed text), runs the method's steps through the model router,
   records every call's cost, and applies the founder's decisions to the Evidence Ledger. */

let gen: Generate = liveGenerate;
/** Tests swap in a fake provider. */
export function useGenerator(g: Generate) { gen = g; }

export const BIG_DECISIONS = ["idea_card", "problem_statement", "concept_choice", "brand_story"];

export async function getVenture(c: Ctx, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id || "")) throw new HttpError(400, "Unknown venture.");
  const { data } = await c.sb.from("vx_ventures").select("*").eq("id", id).eq("workspace_id", c.ws).maybeSingle();
  if (!data) throw new HttpError(404, "This venture does not exist or is not in your workspace.");
  return data as { id: string; workspace_id: string; name: string; language: LangCode; stage: Stage; status: string; pass_id: string | null; created_at: string };
}

export async function planFor(c: Ctx, v: { pass_id: string | null }): Promise<Entitlement> {
  const { data: w } = await c.sb.from("vx_workspaces").select("plan,plan_until").eq("id", c.ws).maybeSingle();
  let pass: { expires_at: string | null } | null = null;
  if (v.pass_id) pass = (await c.sb.from("vx_venture_passes").select("expires_at").eq("id", v.pass_id).maybeSingle()).data;
  return entitlement(w?.plan, w?.plan_until, pass);
}
export async function spentInr(c: Ctx, id: string) {
  const r = await c.sb.rpc("vx_venture_spend", { v: id });
  return Number(r.data || 0);
}

export async function loadState(c: Ctx, id: string): Promise<VentureState & { raw: { artifacts: any[]; interviews: any[]; decisions: any[] } }> {
  const v = await getVenture(c, id);
  const [a, s, e, i, d] = await Promise.all([
    c.sb.from("vx_artifacts").select("id,stage,kind,version,body,status,source,created_at,locked_at").eq("venture_id", id).order("version", { ascending: true }),
    c.sb.from("vx_assumptions").select("id,category,claim,impact,status,created_at").eq("venture_id", id).order("created_at", { ascending: true }),
    c.sb.from("vx_evidence").select("id,assumption_id,level,direction,strength,source_ref,note,created_at").eq("venture_id", id).order("created_at", { ascending: true }),
    c.sb.from("vx_interviews").select("id,token,language,label,status,consent_at,created_at,expires_at").eq("venture_id", id).order("created_at", { ascending: true }),
    c.sb.from("vx_decisions").select("id,stage,verdict,artifact_id,body,created_at").eq("venture_id", id).order("created_at", { ascending: true }),
  ]);
  const ivIds = (i.data || []).map((x: any) => x.id);
  const ans = ivIds.length ? (await c.sb.from("vx_interview_answers").select("interview_id,question,kind,transcript,detected_language,created_at").in("interview_id", ivIds).order("created_at", { ascending: true })).data || [] : [];
  const artifacts: ArtifactRow[] = (a.data || []).map((x: any) => ({ id: x.id, kind: x.kind, stage: x.stage, version: x.version, status: x.status, value: tryOpen(id, x.body), source: x.source, created_at: x.created_at }));
  return {
    venture: { id, name: v.name, language: v.language, stage: v.stage },
    artifacts,
    assumptions: (s.data || []).map((x: any) => ({ id: x.id, category: x.category, claim: tryOpen<string>(id, x.claim) || "", impact: x.impact, status: x.status })),
    evidence: (e.data || []).map((x: any) => ({ ...x, note: tryOpen<string>(id, x.note) || "" })),
    interviews: (i.data || []).map((x: any) => ({ id: x.id, label: x.label, language: x.language, status: x.status,
      answers: ans.filter((y: any) => y.interview_id === x.id).map((y: any) => ({ question: y.question, kind: y.kind, transcript: tryOpen<string>(id, y.transcript) || "" })) })),
    raw: { artifacts: a.data || [], interviews: i.data || [], decisions: (d.data || []).map((x: any) => ({ ...x, body: tryOpen(id, x.body) })) },
  };
}

export async function logCalls(c: Ctx, ventureId: string | null, calls: Call[]) {
  if (!calls.length) return;
  await c.sb.from("vx_model_calls").insert(calls.map((k) => ({ workspace_id: c.ws, venture_id: ventureId, task: k.task, provider: k.provider, model: k.model, tokens_in: k.tokensIn, tokens_out: k.tokensOut, seconds: Math.round(k.seconds * 10) / 10, cost_inr: k.costInr, ok: k.ok, error: k.error || null, created_by: c.user.id })));
}

async function routerConfig(c: Ctx) {
  const { data } = await c.sb.from("vx_settings").select("value").eq("key", "router").maybeSingle();
  return withOverrides(data?.value || {});
}

async function saveArtifact(c: Ctx, ventureId: string, stage: Stage, kind: string, value: any, source: "ai" | "founder" | "ai_edited") {
  const { data: prev } = await c.sb.from("vx_artifacts").select("version").eq("venture_id", ventureId).eq("kind", kind).order("version", { ascending: false }).limit(1).maybeSingle();
  const version = (prev?.version || 0) + 1;
  const { data, error } = await c.sb.from("vx_artifacts").insert({ workspace_id: c.ws, venture_id: ventureId, stage, kind, version, body: sealFor(ventureId, value), source, created_by: c.user.id }).select("id,version").single();
  if (error) throw new HttpError(400, error.message);
  return { id: data.id as string, version: data.version as number };
}

function allowed(ent: Entitlement, stage: Stage) {
  if (!R1_STAGES.includes(stage)) throw new HttpError(400, "This stage arrives in a later release.", "not_yet");
  if (!ent.stages.includes(stage)) throw new HttpError(402, `${ent.label} does not include this stage. An Idea Pass (₹1,999, one idea, 45 days) unlocks every stage.`, "upgrade");
}

/** Run one step of the method: draft an artifact with the routed model and keep it as a draft for the founder. */
export async function runStep(c: Ctx, ventureId: string, stepKey: string, input: Record<string, any> = {}) {
  const step = STEPS[stepKey]; if (!step) throw new HttpError(400, "Unknown step.");
  const v = await getVenture(c, ventureId);
  if (v.status !== "active") throw new HttpError(409, "This venture is paused or closed.");
  const ent = await planFor(c, v); allowed(ent, step.stage);
  const state = await loadState(c, ventureId);
  if (step.kind === "brand_story" || step.kind === "messaging_house") {
    const drafts = state.artifacts.filter((a) => a.kind === step.kind).length;
    if (drafts >= ent.storyDrafts) throw new HttpError(402, `${ent.label} includes ${ent.storyDrafts} story draft${ent.storyDrafts > 1 ? "s" : ""}. An Idea Pass unlocks more.`, "upgrade");
  }
  if (stepKey === "empathy_map" && !state.interviews.some((i) => i.answers.length)) throw new HttpError(409, "No interview answers yet. Send the guide to a few customers first.");
  if (stepKey === "interview_guide" && input.language && !isLang(input.language)) throw new HttpError(400, "Unknown language.");
  const b = step.build(state, input);
  const cfg = await routerConfig(c);
  const spent = await spentInr(c, ventureId);
  const started = Date.now();
  let res;
  try { res = await run(gen, { task: step.task, system: b.system, prompt: b.prompt, maxTokens: b.maxTokens, validate: (o) => step.validate(o, state, input), spentInr: spent, capInr: ent.costCapInr, budgetMs: Number(input.__budgetMs) || 26000, routes: cfg.routes, prices: cfg.prices }); }
  catch (e: any) { await logCalls(c, ventureId, e.calls || []); if (e.code === "cost_cap") throw new HttpError(402, e.message, "cost_cap"); throw new HttpError(502, e.message, "ai_failed"); }
  await logCalls(c, ventureId, res.calls);
  const art = await saveArtifact(c, ventureId, step.stage, step.kind, res.value, "ai");
  await logEvent(c, "venture_step", { step: stepKey, model: res.model, ok: !res.problems.length, ms: Date.now() - started });
  return { artifact: { ...art, kind: step.kind, stage: step.stage, status: "draft", value: res.value }, problems: res.problems, model: res.model, cost: res.calls.reduce((n, k) => n + k.costInr, 0) };
}

/** The critic argues against a draft before it is locked. Kept as its own artifact so the decision record can cite it. */
export async function critique(c: Ctx, ventureId: string, artifactId: string) {
  const v = await getVenture(c, ventureId);
  const ent = await planFor(c, v);
  const state = await loadState(c, ventureId);
  const a = state.artifacts.find((x) => x.id === artifactId); if (!a) throw new HttpError(404, "Unknown draft.");
  const p = criticPrompt(state, a.kind, a.value);
  const cfg = await routerConfig(c);
  let res;
  try { res = await run(gen, { task: "critic", system: p.system, prompt: p.prompt, maxTokens: p.maxTokens, validate: validateCritic, spentInr: await spentInr(c, ventureId), capInr: ent.costCapInr, routes: cfg.routes, prices: cfg.prices }); }
  catch (e: any) { await logCalls(c, ventureId, e.calls || []); if (e.code === "cost_cap") throw new HttpError(402, e.message, "cost_cap"); throw new HttpError(502, e.message, "ai_failed"); }
  await logCalls(c, ventureId, res.calls);
  const art = await saveArtifact(c, ventureId, a.stage, "critique", { of: artifactId, kind: a.kind, ...res.value }, "ai");
  return { critique: { id: art.id, ...res.value } };
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Lock a draft: the founder accepts it (optionally edited), with a reason; big decisions need the critic first. */
export async function lock(c: Ctx, ventureId: string, artifactId: string, opts: { edited?: any; reason?: string }) {
  const v = await getVenture(c, ventureId);
  const state = await loadState(c, ventureId);
  const a = state.artifacts.find((x) => x.id === artifactId);
  if (!a || a.status !== "draft" || a.kind === "critique") throw new HttpError(409, "Only a draft can be locked.");
  const ent = await planFor(c, v); allowed(ent, a.stage);
  let target = { id: a.id!, value: a.value };
  if (opts.edited !== undefined) {
    const step = STEPS[a.kind];
    const checked = step ? step.validate(opts.edited, state, { language: a.value?.language }) : { value: opts.edited, problems: [] };
    if (checked.problems.length) throw new HttpError(400, "Your edit needs a fix: " + checked.problems.join("; "));
    const saved = await saveArtifact(c, ventureId, a.stage, a.kind, checked.value, "ai_edited");
    target = { id: saved.id, value: checked.value };
  }
  const crit = state.artifacts.filter((x) => x.kind === "critique" && x.value?.of === a.id).pop();
  if (BIG_DECISIONS.includes(a.kind) && !crit) throw new HttpError(409, "Hear the critic first: this is a big decision.", "critic_first");
  const reason = String(opts.reason || "").trim().slice(0, 1000);
  if (BIG_DECISIONS.includes(a.kind) && reason.length < 10) throw new HttpError(400, "Say in a sentence why you are going ahead despite the critic.");
  const up = await c.sb.from("vx_artifacts").update({ status: "locked" }).eq("id", target.id);
  if ((up as any).error) throw new HttpError(400, (up as any).error.message);
  await c.sb.from("vx_decisions").insert({ workspace_id: c.ws, venture_id: ventureId, stage: a.stage, verdict: opts.edited !== undefined ? "edit" : "accept", artifact_id: target.id, body: sealFor(ventureId, { kind: a.kind, reason, critic: crit?.value || null }), decided_by: c.user.id });
  await applyToLedger(c, ventureId, state, a.kind, target.value);
  await logEvent(c, "venture_lock", { kind: a.kind, edited: opts.edited !== undefined });
  return { locked: target.id };
}

async function addAssumptions(c: Ctx, ventureId: string, state: VentureState, list: { category: string; claim: string; impact: number }[]) {
  const have = new Set(state.assumptions.map((x) => norm(x.claim)));
  const rows = list.filter((x) => x.claim && !have.has(norm(x.claim)) && CATEGORIES.includes(x.category as any))
    .map((x) => ({ workspace_id: c.ws, venture_id: ventureId, category: x.category, claim: sealFor(ventureId, x.claim), impact: x.impact, created_by: c.user.id }));
  if (rows.length) await c.sb.from("vx_assumptions").insert(rows);
}

async function applyToLedger(c: Ctx, ventureId: string, state: VentureState, kind: string, value: any) {
  if (kind === "idea_card") await addAssumptions(c, ventureId, state, value.assumptions || []);
  if (kind === "problem_statement") await addAssumptions(c, ventureId, state, value.risky_assumptions || []);
  if (kind === "brand_story") await addAssumptions(c, ventureId, state, [{ category: "story", claim: `Customers can repeat the story back in their own words: "${String(value.one_liner || "").slice(0, 200)}"`, impact: 4 }]);
  if (kind === "empathy_map") {
    const byLabel = new Map(state.interviews.map((i) => [i.label, i.id]));
    const rows: any[] = [];
    for (const chk of value.assumption_checks || []) {
      if (!["supports", "contradicts", "mixed"].includes(chk.direction)) continue;
      const asm = state.assumptions.find((x) => norm(x.claim) === norm(chk.claim));
      if (!asm) continue;
      for (const who of new Set<string>(chk.who || [])) {
        const iv = byLabel.get(who); if (!iv) continue;
        const ref = `interview:${iv}`;
        if (state.evidence.some((e) => e.assumption_id === asm.id && e.source_ref === ref)) continue;
        rows.push({ workspace_id: c.ws, venture_id: ventureId, assumption_id: asm.id, level: "conversation", direction: chk.direction, strength: 2, source_ref: ref, note: sealFor(ventureId, chk.why || ""), created_by: c.user.id });
      }
    }
    if (rows.length) await c.sb.from("vx_evidence").insert(rows);
    const ids = [...new Set(rows.map((r) => r.source_ref.slice(10)))];
    if (ids.length) await c.sb.from("vx_interviews").update({ status: "analysed" }).in("id", ids);
  }
}

/** The founder picks a concept (Ideate): kept as a locked artifact with the reason, after the critic has spoken. */
export async function chooseConcept(c: Ctx, ventureId: string, conceptsId: string, name: string, reason: string) {
  const v = await getVenture(c, ventureId); allowed(await planFor(c, v), "ideate");
  const state = await loadState(c, ventureId);
  const cs = state.artifacts.find((x) => x.id === conceptsId && x.kind === "concepts");
  const pick = cs?.value?.concepts?.find((x: any) => x.name === name);
  if (!pick) throw new HttpError(400, "Pick one of the concepts.");
  if (String(reason || "").trim().length < 10) throw new HttpError(400, "Say in a sentence why this concept.");
  const draft = await saveArtifact(c, ventureId, "ideate", "concept_choice", { ...pick, reason: String(reason).trim().slice(0, 1000), from: conceptsId }, "founder");
  return { draft };
}

/** Log evidence by hand: desk research, a synthetic answer, or the founder's own notes of a real conversation. */
export async function addEvidence(c: Ctx, ventureId: string, e: { assumption_id?: string | null; level: string; direction: string; strength?: number; note: string; person?: string }) {
  await getVenture(c, ventureId);
  if (!["desk", "synthetic", "conversation"].includes(e.level)) throw new HttpError(400, "Only desk research, synthetic answers and conversation notes can be logged by hand. Sales and behaviour come from your store and test pages.");
  if (!["supports", "contradicts", "mixed"].includes(e.direction)) throw new HttpError(400, "Say whether it supports or contradicts the assumption.");
  const note = String(e.note || "").trim(); if (note.length < 10) throw new HttpError(400, "Write what you heard or found, in a sentence or two.");
  const person = String(e.person || "").trim().toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, "").slice(0, 40);
  if (e.level === "conversation" && !person) throw new HttpError(400, "Name or label the person you spoke to, so one conversation is counted once.");
  const source_ref = e.level === "conversation" ? `note:${person}` : e.level === "synthetic" ? "synthetic" : "desk";
  const { error } = await c.sb.from("vx_evidence").insert({ workspace_id: c.ws, venture_id: ventureId, assumption_id: e.assumption_id || null, level: e.level, direction: e.direction, strength: Math.max(1, Math.min(3, Math.round(Number(e.strength) || 2))), source_ref, note: sealFor(ventureId, note.slice(0, 2000)), created_by: c.user.id });
  if (error) throw new HttpError(400, error.message);
  return { ok: true };
}

/** Move to the next stage when the exit test passes. */
export async function advance(c: Ctx, ventureId: string) {
  const v = await getVenture(c, ventureId);
  const state = await loadState(c, ventureId);
  const ex = exitTest(v.stage, state);
  if (!ex.passed) throw Object.assign(new HttpError(409, "Finish this stage first: " + ex.checks.filter((x) => !x.ok).map((x) => x.label).join("; "), "exit_test"), { detail: JSON.stringify(ex.checks) });
  const next = nextStage(v.stage);
  if (!next || !R1_STAGES.includes(next)) return { stage: v.stage, done: true, exit: ex };
  allowed(await planFor(c, v), next);
  await c.sb.from("vx_ventures").update({ stage: next }).eq("id", ventureId);
  await logEvent(c, "venture_stage", { from: v.stage, to: next });
  return { stage: next, done: false, exit: ex };
}

export async function createVenture(c: Ctx, name: string, language: string) {
  const n = String(name || "").trim().slice(0, 80); if (!n) throw new HttpError(400, "Give the idea a working name.");
  const lang = isLang(language) ? language : "en";
  const { data: w } = await c.sb.from("vx_workspaces").select("plan,plan_until").eq("id", c.ws).maybeSingle();
  const ent = entitlement(w?.plan, w?.plan_until, null);
  const { data: existing } = await c.sb.from("vx_ventures").select("id,pass_id,status").eq("workspace_id", c.ws);
  const planned = (existing || []).filter((x: any) => !x.pass_id && x.status === "active").length;
  let usePass = false;
  if (planned >= ent.ventures) {
    const { data: free } = await c.sb.from("vx_venture_passes").select("id").eq("workspace_id", c.ws).is("venture_id", null);
    if (!free || !free.length) throw new HttpError(402, `${ent.label} includes ${ent.ventures} active venture${ent.ventures > 1 ? "s" : ""}. Buy an Idea Pass for this idea, or pause another one.`, "upgrade");
    usePass = true;
  }
  const { data, error } = await c.sb.from("vx_ventures").insert({ workspace_id: c.ws, name: n, language: lang, created_by: c.user.id }).select("*").single();
  if (error) throw new HttpError(400, error.message);
  if (usePass) { const r = await c.sb.rpc("vx_use_pass", { v: data.id }); if (r.error) throw new HttpError(400, r.error.message); data.pass_id = r.data?.pass; }
  await logEvent(c, "venture_created", { language: lang });
  return data;
}

export function exitFor(state: VentureState) { return exitTest(state.venture.stage, state); }
export { locked, isStage };

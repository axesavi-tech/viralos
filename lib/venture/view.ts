import { confidence, riskiest, STAGE_NAMES, LEVEL_NAMES, R1_STAGES, type Entitlement, type Stage } from "./core";
import { exitTest, realConversations, STEPS, STEPS_BY_STAGE, type VentureState } from "./method";

/* What the Venture Room shows: the latest draft and locked version of each artifact, the ledger with confidence,
   the riskiest assumptions, the exit test, and "This week": the one thing to do next. Pure. */

export function nextAction(s: VentureState): { label: string; step?: string; kind?: string; action?: string } {
  const st = s.venture.stage;
  const has = (k: string, status?: string) => s.artifacts.some((a) => a.kind === k && (!status || a.status === status));
  if (st === "spark") return has("idea_card", "locked") ? { label: "Move on to talking to customers", action: "advance" } : has("idea_card") ? { label: "Review your idea card, hear the critic, then approve it", kind: "idea_card" } : { label: "Write your idea in a few lines", step: "idea_card" };
  if (st === "empathise") {
    if (!has("interview_guide", "locked")) return has("interview_guide") ? { label: "Approve your interview guide", kind: "interview_guide" } : { label: "Get an interview guide in your customer's language", step: "interview_guide" };
    const n = realConversations(s);
    if (n < 5) return { label: `Send the guide on WhatsApp: ${n} of 5 conversations so far`, action: "interviews" };
    if (!has("empathy_map", "locked")) return has("empathy_map") ? { label: "Review what customers said and approve the empathy map", kind: "empathy_map" } : { label: "Turn the answers into an empathy map", step: "empathy_map" };
    return { label: "Move on to defining the problem", action: "advance" };
  }
  if (st === "define") return has("problem_statement", "locked") ? { label: "Move on to ideas", action: "advance" } : has("problem_statement") ? { label: "Sign off the problem in your customer's words", kind: "problem_statement" } : { label: "Define the problem worth solving", step: "problem_statement" };
  if (st === "ideate") {
    if (!has("concepts")) return { label: "Generate three different concepts", step: "concepts" };
    if (!has("concept_choice", "locked")) return { label: "Choose one concept and say why", kind: "concept_choice" };
    return { label: "Move on to your story", action: "advance" };
  }
  if (st === "story") {
    if (!has("brand_story", "locked")) return has("brand_story") ? { label: "Shape and approve your brand story", kind: "brand_story" } : { label: "Draft your brand story", step: "brand_story" };
    if (!has("messaging_house", "locked")) return has("messaging_house") ? { label: "Approve your messaging house", kind: "messaging_house" } : { label: "Build your messaging house", step: "messaging_house" };
    return exitTest("story", s).passed ? { label: "Export your Venture Canvas", action: "canvas" } : { label: "Test the one-line story on 5 real people", action: "evidence" };
  }
  return { label: "Next stages arrive in Release 2" };
}

export function view(s: VentureState, ent: Entitlement, spent: number, extra: { status: string; pass?: { expires_at: string | null } | null; decisions?: any[] } = { status: "active" }) {
  const byKind: Record<string, { draft: any; locked: any; versions: number }> = {};
  for (const a of s.artifacts) {
    const k = (byKind[a.kind] ||= { draft: null, locked: null, versions: 0 });
    k.versions++;
    const row = { id: a.id, kind: a.kind, version: a.version, status: a.status, value: a.value, stage: a.stage };
    if (a.status === "locked") k.locked = row;
    if (a.status === "draft" && (!k.draft || a.version > k.draft.version)) k.draft = row;
  }
  const critiques = s.artifacts.filter((a) => a.kind === "critique").map((a) => ({ id: a.id, ...a.value }));
  const ledger = s.assumptions.map((a) => {
    const ev = s.evidence.filter((e) => e.assumption_id === a.id);
    return { ...a, confidence: confidence(ev), evidence: ev.map((e) => ({ id: e.id, level: e.level, levelName: LEVEL_NAMES[e.level], direction: e.direction, strength: e.strength, source: e.source_ref, note: e.note })) };
  });
  return {
    venture: { ...s.venture, status: extra.status, stageName: STAGE_NAMES[s.venture.stage] },
    journey: R1_STAGES.map((st) => ({ stage: st, name: STAGE_NAMES[st], allowed: ent.stages.includes(st), steps: (STEPS_BY_STAGE[st] || []).map((k) => ({ key: k, title: STEPS[k].title, method: STEPS[k].method })), exit: exitTest(st as Stage, s) })),
    artifacts: byKind, critiques,
    ledger, riskiest: riskiest(s.assumptions, s.evidence, 3).map((r) => ({ id: r.id, claim: r.claim, category: r.category, impact: r.impact, risk: r.risk, verdict: r.confidence.verdict })),
    interviews: s.interviews.map((i) => ({ id: i.id, label: i.label, language: i.language, status: i.status, answers: i.answers })),
    conversations: realConversations(s),
    exit: exitTest(s.venture.stage, s),
    next: nextAction(s),
    plan: { label: ent.label, stages: ent.stages, interviews: ent.interviewsPerVenture, storyLanguages: ent.storyLanguages, capInr: ent.costCapInr, spentInr: Math.round(spent * 100) / 100, pass: extra.pass || null },
    decisions: extra.decisions || [],
  };
}

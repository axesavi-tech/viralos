/* Kathavi Release 1 "Idea to story": the shared vocabulary of the journey, the Evidence Ledger and plan entitlements.
   Pure functions only, so every rule here is unit-tested without a database or a model. */

export const STAGES = ["spark", "empathise", "define", "ideate", "story", "prototype", "test", "roadmap", "run"] as const;
export type Stage = (typeof STAGES)[number];
export const R1_STAGES: Stage[] = ["spark", "empathise", "define", "ideate", "story"];
export const isStage = (s: any): s is Stage => STAGES.includes(s);
export const STAGE_NAMES: Record<Stage, string> = {
  spark: "Spark", empathise: "Empathise", define: "Define", ideate: "Ideate", story: "Story",
  prototype: "Prototype", test: "Test", roadmap: "Roadmap", run: "Run",
};
export const nextStage = (s: Stage): Stage | null => STAGES[STAGES.indexOf(s) + 1] ?? null;

/* ---------- Evidence Ledger ---------- */
export const LEVELS = ["assumption", "desk", "synthetic", "conversation", "behaviour", "sales"] as const;
export type Level = (typeof LEVELS)[number];
export const LEVEL_NAMES: Record<Level, string> = {
  assumption: "Assumption", desk: "Desk research", synthetic: "Synthetic panel",
  conversation: "Real conversations", behaviour: "Real behaviour", sales: "Sales",
};
/** How much one piece of evidence at each level moves confidence. Synthetic counts like desk research: it can sharpen a
 *  question, never prove demand. */
export const LEVEL_WEIGHT: Record<Level, number> = { assumption: 0, desk: 1, synthetic: 1, conversation: 3, behaviour: 6, sales: 10 };
/** Evidence that counts toward a go decision. */
export const REAL: Level[] = ["conversation", "behaviour", "sales"];
export const CATEGORIES = ["customer", "problem", "solution", "price", "channel", "story", "other"] as const;
export type Category = (typeof CATEGORIES)[number];

export type Evidence = { id?: string; assumption_id?: string | null; level: Level; direction: "supports" | "contradicts" | "mixed"; strength: 1 | 2 | 3; source_ref?: string | null };
export type Assumption = { id: string; category: Category; claim: string; impact: number; status?: string };

export type Confidence = {
  score: number;              // -100..100: how far the evidence leans, signed
  level: Level;               // the strongest level of evidence on file
  real: number;               // pieces of real evidence (conversation or better)
  sources: number;            // distinct sources of real evidence
  verdict: "untested" | "leaning_yes" | "supported" | "leaning_no" | "contradicted" | "mixed";
};

/** Confidence in one assumption from its evidence. Real evidence from distinct sources is required for a firm verdict,
 *  so ten synthetic answers can never outweigh three real conversations. */
export function confidence(ev: Evidence[]): Confidence {
  let plus = 0, minus = 0, top: Level = "assumption", real = 0;
  const srcs = new Set<string>();
  for (const e of ev) {
    if (!LEVELS.includes(e.level)) continue;
    const w = LEVEL_WEIGHT[e.level] * Math.min(3, Math.max(1, e.strength || 1));
    if (e.direction === "supports") plus += w; else if (e.direction === "contradicts") minus += w; else { plus += w / 3; minus += w / 3; }
    if (LEVELS.indexOf(e.level) > LEVELS.indexOf(top)) top = e.level;
    if (REAL.includes(e.level)) { real++; srcs.add(e.source_ref || `anon:${real}`); }
  }
  const total = plus + minus;
  const score = total ? Math.round(((plus - minus) / total) * Math.min(100, total * 4)) : 0;
  let verdict: Confidence["verdict"] = "untested";
  if (total > 0) {
    const firm = srcs.size >= 3 || ev.some((e) => e.level === "sales" || (e.level === "behaviour" && e.strength >= 2));
    if (score >= 40) verdict = firm ? "supported" : "leaning_yes";
    else if (score <= -40) verdict = firm ? "contradicted" : "leaning_no";
    else verdict = plus && minus ? "mixed" : score > 0 ? "leaning_yes" : score < 0 ? "leaning_no" : "untested";
  }
  return { score, level: top, real, sources: srcs.size, verdict };
}

/** The assumption map: riskiest first = high impact and weak evidence. */
export function riskiest(assumptions: Assumption[], ev: Evidence[], n = 3) {
  return assumptions
    .filter((a) => a.status !== "retired")
    .map((a) => { const c = confidence(ev.filter((e) => e.assumption_id === a.id)); const certainty = Math.max(0, c.score) / 100 * (c.sources >= 3 ? 1 : 0.5); return { ...a, confidence: c, risk: Math.round(a.impact * 20 * (1 - certainty)) }; })
    .sort((x, y) => y.risk - x.risk || y.impact - x.impact)
    .slice(0, n);
}

/* ---------- Plans and entitlements ---------- */
export type Plan = "free" | "creator" | "founder" | "growth" | "professional" | "agency";
export type Entitlement = { stages: Stage[]; ventures: number; interviewsPerVenture: number; storyLanguages: number; storyDrafts: number; costCapInr: number; label: string };
const ALL = R1_STAGES;
export const ENTITLEMENTS: Record<Plan | "pass", Entitlement> = {
  // Spark: anyone with an idea, free. Spark, Empathise (guide + 3 interviews), Define and one Story draft.
  free:         { label: "Spark (free)", stages: ["spark", "empathise", "define", "story"], ventures: 1, interviewsPerVenture: 3, storyLanguages: 1, storyDrafts: 1, costCapInr: 60 },
  pass:         { label: "Idea Pass", stages: ALL, ventures: 1, interviewsPerVenture: 20, storyLanguages: 9, storyDrafts: 20, costCapInr: 650 },
  creator:      { label: "Creator", stages: ALL, ventures: 1, interviewsPerVenture: 10, storyLanguages: 3, storyDrafts: 10, costCapInr: 330 },
  founder:      { label: "Founder", stages: ALL, ventures: 1, interviewsPerVenture: 40, storyLanguages: 9, storyDrafts: 40, costCapInr: 830 },
  growth:       { label: "Growth", stages: ALL, ventures: 3, interviewsPerVenture: 40, storyLanguages: 9, storyDrafts: 40, costCapInr: 770 },
  professional: { label: "Professional", stages: ALL, ventures: 3, interviewsPerVenture: 40, storyLanguages: 9, storyDrafts: 40, costCapInr: 660 },
  agency:       { label: "Agency", stages: ALL, ventures: 10, interviewsPerVenture: 40, storyLanguages: 9, storyDrafts: 40, costCapInr: 500 },
};
/** What a venture may do: an active Idea Pass on the venture beats the workspace plan; an expired plan falls back to free. */
export function entitlement(plan: string | null | undefined, planUntil: string | null | undefined, pass?: { expires_at: string | null } | null, now = Date.now()): Entitlement {
  if (pass?.expires_at && Date.parse(pass.expires_at) > now) return ENTITLEMENTS.pass;
  const p = (plan || "free") as Plan;
  if (p !== "free" && planUntil && Date.parse(planUntil) > now && ENTITLEMENTS[p]) return ENTITLEMENTS[p];
  return ENTITLEMENTS.free;
}

/* Shared fakes for Release 1 tests: a fake model that returns valid method outputs, and a fake database with the
   defaults and functions the venture store needs. */
import { fakeDb } from "./fakeDb.mts";
import type { Generate } from "../../lib/models/router.ts";
export const WS = "33333333-3333-3333-3333-333333333333", USER = "44444444-4444-4444-4444-444444444444";
export const future = new Date(Date.now() + 30 * 86400e3).toISOString();

export const OUT: Record<string, any> = {
  idea_card: { customer: "Women teachers in Pune, 28-40, who wear sarees to school", problem: "Handloom sarees crease and fade within a term", offer: "Sambalpuri cotton sarees made for the school day", unknowns: [],
    assumptions: [{ category: "customer", claim: "Teachers buy their own sarees online", impact: 4 }, { category: "price", claim: "Teachers pay ₹2,500 for a work saree", impact: 5 }, { category: "problem", claim: "Creasing is the main complaint", impact: 4 }] },
  interview_guide: { intro: "Hi! A few questions about your workday.", closing: "Thank you!", questions: ["Tell me about the last saree you bought for school.", "Where did you buy it?", "What did it cost?", "How did it look after a month?", "What did you do about it?"].map((q) => ({ q, why: "problem" })) },
  empathy_map: { says: ["They crease"], needs: [{ need: "Sarees that stay crisp", count: 5, quotes: [{ text: "creased by lunch", who: "R1" }] }], assumption_checks: [{ claim: "Creasing is the main complaint", direction: "supports", who: ["R1", "R2", "R3"], why: "said unprompted" }] },
  problem_statement: { pov: "Teachers need sarees that stay crisp all day because they are judged on appearance", hmw: ["HMW keep cotton crisp?", "HMW make care easy?", "HMW make it a uniform?"], jobs: [{ situation: "dressing at 7 am", motivation: "look neat", outcome: "feel confident in class" }],
    risky_assumptions: [{ category: "price", claim: "Teachers pay ₹2,500 for a work saree", impact: 5 }, { category: "channel", claim: "School WhatsApp groups spread word", impact: 3 }, { category: "solution", claim: "Starch-free finish keeps shape", impact: 4 }] },
  concepts: { concepts: ["School Edit", "Term Pack", "Care Club"].map((n) => ({ name: n, idea: n + " idea", positioning: `For teachers who need crisp sarees, ${n} is the handloom that lasts`, price: { hypothesis_inr: "2500", reasoning: "said" }, riskiest: "price", cheapest_test: "pre-orders" })) },
  brand_story: { hero: { who: "A teacher", wants: "grace all day" }, problem: { external: "creases", internal: "feels untidy" }, guide: { empathy: "We grew up among looms" }, plan: ["Pick", "Wear", "Wash"], call_to_action: "Shop the School Edit", stakes: "another term of creases", success: "crisp at 4 pm",
    spine: ["Once", "Every day", "One day", "Because", "Because", "Until"], rasa: { name: "shanta" }, moral: "Grace should last", one_liner: "Handloom made for the school day", taglines: ["a", "b", "c"], names: [] },
  messaging_house: { umbrella: "Crisp till the last bell", pillars: [{ pillar: "Made to last", proof: ["to prove: wash test"] }, { pillar: "Woven by families", proof: ["Bargarh weavers"] }], voice: [{ is: "warm", not: "gushing" }, { is: "plain", not: "salesy" }, { is: "proud", not: "boastful" }] },
};
export const gen: Generate & { calls: string[] } = Object.assign(async (_t: any, r: any) => {
  const p = r.prompt as string;
  const key = /critic|argue against/i.test(r.system) ? "critic" : /messaging house/i.test(r.system) ? "messaging_house" : /sharpen a raw idea/i.test(r.system) ? "idea_card" : /interview guides/i.test(r.system) ? "interview_guide" : /cluster real interview/i.test(r.system) ? "empathy_map" : /define the problem/i.test(r.system) ? "problem_statement" : /genuinely different concepts/i.test(r.system) ? "concepts" : "brand_story";
  gen.calls.push(key);
  const out = key === "critic" ? { objection: "Teachers may not pay ₹2,500", would_change_my_mind: "five pre-orders", risk: "medium", missing_evidence: [] } : OUT[key];
  return { text: JSON.stringify(out), tokensIn: 2000, tokensOut: 800 };
}, { calls: [] as string[] });

export function setup(plan = "free", planUntil: string | null = null) {
  const uuid = () => ({ id: crypto.randomUUID() });
  const db = fakeDb({ vx_workspaces: [{ id: WS, plan, plan_until: planUntil }], vx_settings: [] }, {
    vx_venture_spend: ({ v }: any) => db.tables.vx_model_calls?.filter((x: any) => x.venture_id === v).reduce((n: number, x: any) => n + x.cost_inr, 0) || 0,
    vx_use_pass: ({ v }: any) => { const p = (db.tables.vx_venture_passes || []).find((x: any) => !x.venture_id); if (!p) throw new Error("no_pass"); p.venture_id = v; p.expires_at = future; db.tables.vx_ventures.find((x: any) => x.id === v).pass_id = p.id; return { pass: p.id, expires_at: future }; },
  }, { vx_ventures: () => ({ ...uuid(), stage: "spark", status: "active", pass_id: null }), vx_artifacts: () => ({ ...uuid(), status: "draft" }), vx_assumptions: () => ({ ...uuid(), status: "open" }), vx_evidence: uuid, vx_decisions: uuid });
  const c: any = { sb: db.sb, user: { id: USER }, ws: WS, role: "owner" };
  return { db, c };
}

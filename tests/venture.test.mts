/* Release 1 "Idea to story": the method, the Evidence Ledger, the model router, sealing, interviews, canvas and costs. */
process.env.VX_ENCRYPTION_KEY ||= "a".repeat(64);
import { test } from "node:test";
import assert from "node:assert/strict";
import { confidence, riskiest, entitlement, ENTITLEMENTS, nextStage, type Evidence } from "../lib/venture/core.ts";
import { STEPS, exitTest, validateCritic, realConversations, type VentureState } from "../lib/venture/method.ts";
import { run, costInr, withOverrides, parseJson, CapError, ROUTES, PRICES, STT_INR_PER_MIN, worstCase, type Generate } from "../lib/models/router.ts";
import { sealFor, openFor, tryOpen } from "../lib/venture/seal.ts";
import { checkAudio, inviteText, inviteLink, newToken, validToken, SARVAM_CODE, RESPONDENT_UI } from "../lib/venture/interviews.ts";
import { renderCanvas } from "../lib/venture/canvas.ts";
import { nextAction, view } from "../lib/venture/view.ts";
import { scriptMix, LANGUAGES, type LangCode } from "../lib/lang.ts";

const base = (over: Partial<VentureState> = {}): VentureState => ({ venture: { id: "11111111-1111-1111-1111-111111111111", name: "Kora", language: "en", stage: "spark" }, artifacts: [], assumptions: [], evidence: [], interviews: [], ...over });
const ev = (level: Evidence["level"], direction: Evidence["direction"], src: string, strength: 1 | 2 | 3 = 2, aid = "a1"): Evidence => ({ assumption_id: aid, level, direction, strength, source_ref: src });

/* ---------- Evidence Ledger ---------- */
test("confidence: untested with no evidence", () => assert.equal(confidence([]).verdict, "untested"));
test("confidence: ten synthetic answers never make an assumption 'supported'", () => {
  const c = confidence(Array.from({ length: 10 }, (_, i) => ev("synthetic", "supports", "synthetic", 3)));
  assert.notEqual(c.verdict, "supported"); assert.equal(c.real, 0);
});
test("confidence: three real conversations from different people support it", () => {
  const c = confidence([ev("conversation", "supports", "interview:1"), ev("conversation", "supports", "interview:2"), ev("conversation", "supports", "interview:3")]);
  assert.equal(c.verdict, "supported"); assert.equal(c.sources, 3); assert.equal(c.level, "conversation");
});
test("confidence: the same person three times counts once", () => {
  const c = confidence([ev("conversation", "supports", "note:asha"), ev("conversation", "supports", "note:asha"), ev("conversation", "supports", "note:asha")]);
  assert.equal(c.sources, 1); assert.equal(c.verdict, "leaning_yes");
});
test("confidence: one sale outweighs desk research against it", () => {
  const c = confidence([ev("desk", "contradicts", "desk", 3), ev("sales", "supports", "order:1", 1)]);
  assert.ok(c.score > 0); assert.equal(c.level, "sales");
});
test("confidence: contradicting real evidence is 'contradicted'", () => {
  assert.equal(confidence([ev("conversation", "contradicts", "i:1"), ev("conversation", "contradicts", "i:2"), ev("conversation", "contradicts", "i:3")]).verdict, "contradicted");
});
test("riskiest: high impact with weak evidence comes first", () => {
  const A = [{ id: "a1", category: "price" as const, claim: "They pay ₹2,500", impact: 5 }, { id: "a2", category: "customer" as const, claim: "Teachers buy online", impact: 5 }, { id: "a3", category: "channel" as const, claim: "Instagram works", impact: 2 }];
  const E = [1, 2, 3, 4, 5].map((n) => ev("conversation", "supports", "i:" + n, 3, "a2")); // a2: five people, strongly
  const r = riskiest(A, E, 3);
  assert.equal(r[0].id, "a1"); assert.equal(r[1].id, "a3"); assert.equal(r[2].id, "a2");
});

/* ---------- plans ---------- */
test("entitlement: an active Idea Pass beats a free workspace; an expired plan falls back to free", () => {
  const future = new Date(Date.now() + 86400e3).toISOString(), past = new Date(Date.now() - 1000).toISOString();
  assert.equal(entitlement("free", null, { expires_at: future }).label, "Idea Pass");
  assert.equal(entitlement("founder", past, null).label, "Spark (free)");
  assert.equal(entitlement("founder", future, null).label, "Founder");
  assert.equal(entitlement("free", null, { expires_at: past }).label, "Spark (free)");
  assert.ok(!ENTITLEMENTS.free.stages.includes("ideate"));
});
test("every paid plan's AI cap holds the 3x margin on its price", () => {
  // price in rupees per plan (Idea Pass once; plans monthly, per active venture)
  const price: Record<string, number> = { pass: 1999, founder: 2499, growth: 6999 / 3, professional: 5999 / 3, agency: 14999 / 10, creator: 999 };
  for (const [k, p] of Object.entries(price)) assert.ok(ENTITLEMENTS[k as keyof typeof ENTITLEMENTS].costCapInr <= p / 3 + 1, `${k} cap ₹${ENTITLEMENTS[k as keyof typeof ENTITLEMENTS].costCapInr} vs price ₹${p}`);
});
test("nextStage walks the journey", () => { assert.equal(nextStage("spark"), "empathise"); assert.equal(nextStage("run"), null); });

/* ---------- router ---------- */
const fake = (answers: (string | Error)[]): Generate & { seen: any[] } => { const seen: any[] = []; const g: any = async (t: any, r: any) => { seen.push({ t, r }); const a = answers.shift(); if (a instanceof Error) throw a; return { text: a ?? "{}", tokensIn: 1000, tokensOut: 500 }; }; g.seen = seen; return g; };
test("router: primary answers valid JSON first time", async () => {
  const g = fake(['{"ok":1}']);
  const r = await run(g, { task: "spark_draft", prompt: "x", maxTokens: 500, validate: (o) => ({ value: o, problems: [] }) });
  assert.deepEqual(r.value, { ok: 1 }); assert.equal(r.calls.length, 1); assert.equal(r.model, "claude-sonnet-5-5");
  assert.equal(r.calls[0].costInr, costInr("claude-sonnet-5-5", 1000, 500));
});
test("router: a failed validation gets one corrective retry that names the problems", async () => {
  const g = fake(['{"n":1}', '{"n":2}']);
  const r = await run(g, { task: "spark_draft", prompt: "base", maxTokens: 500, validate: (o) => ({ value: o, problems: o.n < 2 ? ["n too small"] : [] }) });
  assert.equal(r.value.n, 2); assert.match(g.seen[1].r.prompt, /n too small/);
});
test("router: a provider error goes to the fallback model", async () => {
  const g = fake([new Error("overloaded"), '{"ok":true}']);
  const r = await run(g, { task: "define_draft", prompt: "x", maxTokens: 500 });
  assert.equal(r.model, "claude-sonnet-5-5"); assert.equal(r.calls[0].ok, false); assert.equal(r.calls[0].model, "claude-opus-5-5");
});
test("router: not JSON → retry asking for JSON only", async () => {
  const g = fake(["Sure! Here it is", '```json\n{"a":1}\n```']);
  const r = await run(g, { task: "spark_draft", prompt: "x", maxTokens: 100 });
  assert.equal(r.value.a, 1); assert.match(g.seen[1].r.prompt, /not valid JSON/);
});
test("router: never starts a call that cannot finish inside the hosting time limit", async () => {
  let t = 0; const g = fake(['{"n":1}', '{"n":1}', '{"n":1}', '{"n":1}']);
  const slow: Generate = async (a, b) => { t += 12000; return g(a, b); };
  const r = await run(slow, { task: "spark_draft", prompt: "x", maxTokens: 100, budgetMs: 26000, now: () => t, validate: (o) => ({ value: o, problems: ["still wrong"] }) });
  assert.ok(r.calls.length <= 2); assert.deepEqual(r.problems, ["still wrong"]);
  for (const s of g.seen) assert.ok(s.r.timeoutMs <= 25000 && s.r.timeoutMs >= 5000);
});
test("router: the venture's cost cap stops a call before money is spent", async () => {
  const g = fake(['{"a":1}']);
  await assert.rejects(run(g, { task: "define_draft", prompt: "x".repeat(30000), maxTokens: 2000, spentInr: 59.9, capInr: 60 }), CapError);
  assert.equal(g.seen.length, 0);
});
test("router: every task has a fallback except deliberate ones, and every routed model has a price", () => {
  for (const [k, r] of Object.entries(ROUTES)) { assert.ok(r.fallback, k); assert.ok(PRICES[r.primary.model], r.primary.model); assert.ok(PRICES[r.fallback!.model], r.fallback!.model); assert.ok(r.timeoutMs <= 25000); }
});
test("router: admin overrides are validated", () => {
  const o = withOverrides({ routes: { critic: { primary: { provider: "openai", model: "gpt-5.2" }, timeoutMs: 99999 }, nope: {} , story_draft: { primary: { provider: "evil", model: "x" } } }, prices: { "gpt-5.2": [100, 800], bad: ["x", 1] } });
  assert.equal(o.routes.critic.primary.model, "gpt-5.2"); assert.equal(o.routes.critic.timeoutMs, ROUTES.critic.timeoutMs);
  assert.equal(o.routes.story_draft.primary.provider, "anthropic"); assert.deepEqual(o.prices["gpt-5.2"], [100, 800]); assert.equal(o.prices.bad, undefined);
});
test("router: a cut-off answer is retried with more room and logged as unusable", async () => {
  const seen: any[] = [];
  const g: Generate = async (_t: any, r: any) => { seen.push(r); return seen.length === 1 ? { text: '{"objection":"Teachers may not', tokensIn: 900, tokensOut: 1200, truncated: true } : { text: '{"ok":1}', tokensIn: 900, tokensOut: 300 }; };
  const r = await run(g, { task: "critic", prompt: "x", maxTokens: 1200 });
  assert.deepEqual(r.value, { ok: 1 }); assert.ok(seen[1].maxTokens > 1200); assert.match(seen[1].prompt, /cut off/);
  assert.match(r.calls[0].error!, /cut off/);
});
test("parseJson tolerates fences and chatter", () => { assert.deepEqual(parseJson("Here:\n```json\n{\"a\":[1]}\n```"), { a: [1] }); assert.throws(() => parseJson("none")); });

/* ---------- method validators ---------- */
const idea = { customer: "Women teachers in Pune, 28-40, who wear sarees to school", problem: "Handloom sarees crease and fade within a term of daily wear", offer: "Sambalpuri cotton sarees made for daily school wear", why_now: "", founder_fit: "Weaver family links in Bargarh", unknowns: ["price they pay now"],
  assumptions: [{ category: "customer", claim: "Teachers buy their own sarees online", impact: 4 }, { category: "price", claim: "They will pay ₹2,500 for a work saree", impact: 5 }, { category: "problem", claim: "Creasing is the main complaint", impact: 4 }] };
test("idea card: valid card passes; 'everyone' is rejected as a customer", () => {
  assert.deepEqual(STEPS.idea_card.validate(idea, base(), {}).problems, []);
  assert.ok(STEPS.idea_card.validate({ ...idea, customer: "Everyone who likes sarees" }, base(), {}).problems.some((p) => /broad/.test(p)));
  assert.ok(STEPS.idea_card.validate({ ...idea, assumptions: [] }, base(), {}).problems.some((p) => /3 assumptions/.test(p)));
});
test("idea card prompt forbids invented facts and carries the founder's words", () => {
  const b = STEPS.idea_card.build(base(), { idea: "Sarees for teachers" });
  assert.match(b.system, /Never invent/); assert.match(b.prompt, /Sarees for teachers/);
});
const guide = (qs: string[]) => ({ intro: "Hi! A few questions about your day.", closing: "Thank you!", questions: qs.map((q) => ({ q, why: "tests the problem" })) });
test("interview guide: Mom Test rules reject hypothetical 'would you buy' questions", () => {
  const good = guide(["Tell me about the last saree you bought for school.", "Where did you buy it?", "What did it cost?", "What happened after a month of wear?", "What did you do about it?"]);
  assert.deepEqual(STEPS.interview_guide.validate(good, base(), {}).problems, []);
  const bad = guide(["Would you buy a cotton saree from us?", "Where did you buy it?", "What did it cost?", "What happened?", "What did you do?"]);
  assert.ok(STEPS.interview_guide.validate(bad, base(), {}).problems.some((p) => /hypothetical/.test(p)));
});
test("interview guide in Odia must be in Odia script", () => {
  const odia = guide(["ଆପଣ ଶେଷ ଥର ସ୍କୁଲ ପାଇଁ କେଉଁ ଶାଢ଼ୀ କିଣିଥିଲେ?", "କେଉଁଠୁ କିଣିଲେ?", "କେତେ ଦାମ୍ ଥିଲା?", "ଗୋଟିଏ ମାସ ପରେ କ'ଣ ହେଲା?", "ଆପଣ କ'ଣ କଲେ?"]);
  odia.intro = "ନମସ୍କାର! କିଛି ପ୍ରଶ୍ନ।";
  assert.deepEqual(STEPS.interview_guide.validate(odia, base(), { language: "or" }).problems, []);
  const english = guide(["Tell me about the last saree.", "Where?", "Cost?", "After a month?", "What did you do?"]);
  assert.ok(STEPS.interview_guide.validate(english, base(), { language: "or" }).problems.some((p) => /Odia script/.test(p)));
});
test("empathy map keeps only quotes respondents actually said", () => {
  const s = base({ interviews: [{ id: "i1", label: "Teacher, Pune", language: "en", status: "done", answers: [{ question: 0, kind: "voice", transcript: "My cotton saree looked old after two washes, I stopped wearing it." }] }] });
  const out = STEPS.empathy_map.validate({ needs: [{ need: "Sarees that survive washing", count: 9, quotes: [{ text: "looked old after two washes", who: "Teacher, Pune" }, { text: "I love silk more than anything", who: "Teacher, Pune" }] }], assumption_checks: [{ claim: "x", direction: "supports", who: ["Teacher, Pune", "Ghost"] }] }, s, {});
  assert.equal(out.value.needs[0].quotes.length, 1); assert.equal(out.value.needs[0].count, 1); assert.deepEqual(out.value.assumption_checks[0].who, ["Teacher, Pune"]);
  const none = STEPS.empathy_map.validate({ needs: [{ need: "x", count: 3, quotes: [{ text: "invented quote here", who: "Teacher, Pune" }] }] }, s, {});
  assert.ok(none.problems.some((p) => /real quote/.test(p)));
});
test("concepts must be genuinely different and positioned", () => {
  const c = (name: string) => ({ name, idea: "idea " + name, positioning: "For x who y, " + name + " is z", price: { hypothesis_inr: "2500" } });
  assert.deepEqual(STEPS.concepts.validate({ concepts: [c("A"), c("B"), c("C")] }, base(), {}).problems, []);
  assert.ok(STEPS.concepts.validate({ concepts: [c("A"), c("a")] }, base(), {}).problems.some((p) => /repeat/.test(p)));
  assert.ok(STEPS.concepts.validate({ concepts: [c("A")] }, base(), {}).problems.length);
});
const story = { hero: { who: "A teacher", wants: "to look graceful all day" }, problem: { external: "sarees crease", internal: "she feels untidy by noon", philosophical: "" }, guide: { empathy: "We grew up among looms", authority: "" }, plan: ["Pick", "Wear", "Wash"], call_to_action: "Shop the school edit", stakes: "Another term of crumpled sarees", success: "Graceful at 4 pm", spine: ["Once", "Every day", "One day", "Because", "Because", "Until finally"], origin_story: "", rasa: { name: "shanta", why: "calm confidence" }, moral: "Grace should last all day", one_liner: "Handloom made for the school day", taglines: ["a", "b", "c"], names: [], unknowns: [] };
test("brand story: complete arc passes; spine needs its beats; origin over 120 words is flagged", () => {
  assert.deepEqual(STEPS.brand_story.validate(story, base(), {}).problems, []);
  assert.ok(STEPS.brand_story.validate({ ...story, spine: ["one"] }, base(), {}).problems.some((p) => /spine/.test(p)));
  assert.ok(STEPS.brand_story.validate({ ...story, origin_story: "word ".repeat(170) }, base(), {}).problems.some((p) => /120 words/.test(p)));
});
test("brand story prompt refuses to invent an origin story the founder did not tell", () => {
  assert.match(STEPS.brand_story.build(base(), {}).prompt, /leave origin_story empty/);
});
test("critic output is normalised", () => {
  const c = validateCritic({ objection: "Teachers may not pay ₹2,500", would_change_my_mind: "5 pre-orders", risk: "extreme" });
  assert.equal(c.value.risk, "medium"); assert.deepEqual(c.problems, []);
});

/* ---------- exit tests ---------- */
const locked = (kind: string, stage: any, value: any, version = 1) => ({ id: kind + version, kind, stage, version, status: "locked" as const, value });
test("Spark closes only with an approved card and 3 assumptions", () => {
  assert.equal(exitTest("spark", base()).passed, false);
  const s = base({ artifacts: [locked("idea_card", "spark", idea)], assumptions: idea.assumptions.map((a, i) => ({ ...a, id: "a" + i })) as any });
  assert.equal(exitTest("spark", s).passed, true);
});
test("Empathise needs 5 real conversations: interviews and logged notes count, one person once", () => {
  const iv = (n: number) => ({ id: "i" + n, label: "R" + n, language: "en" as LangCode, status: "done", answers: [{ question: 0, kind: "text" as const, transcript: "I buy two sarees a year online." }] });
  const s = base({ stage: "empathise" as any, interviews: [iv(1), iv(2), iv(3)], evidence: [ev("conversation", "supports", "note:asha"), ev("conversation", "supports", "note:asha"), ev("synthetic", "supports", "synthetic")],
    artifacts: [locked("interview_guide", "empathise", {}), locked("empathy_map", "empathise", {})] });
  assert.equal(realConversations(s), 4); assert.equal(exitTest("empathise", s).passed, false);
  s.evidence.push(ev("conversation", "supports", "note:ravi")); assert.equal(exitTest("empathise", s).passed, true);
});
test("Story closes only after 5 real people repeat the story back", () => {
  const s = base({ artifacts: [locked("brand_story", "story", story), locked("messaging_house", "story", {})], assumptions: [{ id: "s1", category: "story", claim: "repeat back", impact: 4 }] });
  assert.equal(exitTest("story", s).passed, false);
  s.evidence = [1, 2, 3, 4, 5].map((n) => ev("conversation", "supports", "note:p" + n, 2, "s1")); assert.equal(exitTest("story", s).passed, true);
});
test("Ideate needs a chosen concept with a reason", () => {
  const s = base({ artifacts: [{ id: "c", kind: "concepts", stage: "ideate", version: 1, status: "draft", value: { concepts: [{}, {}] } }, locked("concept_choice", "ideate", { name: "A", reason: "short" })] });
  assert.equal(exitTest("ideate", s).passed, false);
  s.artifacts[1].value.reason = "Teachers said price matters most"; assert.equal(exitTest("ideate", s).passed, true);
});
test("next action follows the journey", () => {
  assert.equal(nextAction(base()).step, "idea_card");
  assert.equal(nextAction(base({ artifacts: [{ id: "x", kind: "idea_card", stage: "spark", version: 1, status: "draft", value: idea }] })).kind, "idea_card");
});

/* ---------- sealing ---------- */
test("seal: round trip, per-venture keys, tamper detection", () => {
  const v1 = "11111111-1111-1111-1111-111111111111", v2 = "22222222-2222-2222-2222-222222222222";
  const s = sealFor(v1, { claim: "ଶାଢ଼ୀ ₹2,500" });
  assert.match(s, /^v1\./); assert.deepEqual(openFor(v1, s), { claim: "ଶାଢ଼ୀ ₹2,500" }); assert.equal(openFor(v1, sealFor(v1, "plain")), "plain");
  assert.equal(tryOpen(v2, s), null, "another venture's key cannot open it");
  const parts = s.split("."); parts[3] = Buffer.from("tampered").toString("base64");
  assert.equal(tryOpen(v1, parts.join(".")), null);
  assert.notEqual(sealFor(v1, "same"), sealFor(v1, "same"), "fresh IV each time");
});

/* ---------- interviews ---------- */
test("audio checks: type, size and the 30-second limit", () => {
  assert.equal(checkAudio("audio/webm;codecs=opus", 40_000, 12), null);
  assert.match(checkAudio("video/mp4", 40_000, 12)!, /format/);
  assert.match(checkAudio("audio/webm", 100, 12)!, /empty/);
  assert.match(checkAudio("audio/webm", 40_000, 45)!, /30 seconds/);
  assert.match(checkAudio("audio/webm", 9_000_000, 20)!, /too large/);
});
test("invites are in the respondent's own script, and links are unguessable", () => {
  for (const l of Object.keys(LANGUAGES) as LangCode[]) {
    const t = inviteText(l, "Kora", "https://kathavi.com/i/x"); assert.ok(t.includes("Kora") && t.includes("https://kathavi.com/i/x"));
    if (!["en", "hi-Latn"].includes(l)) { const m = scriptMix(t, ["Kora", "https://kathavi.com/i/x"]); assert.ok((m.counts[LANGUAGES[l].script] || 0) / m.total > 0.8, l); }
    assert.ok(RESPONDENT_UI[l].consent.length > 20); assert.ok(SARVAM_CODE[l]);
  }
  assert.equal(SARVAM_CODE.or, "od-IN");
  assert.match(inviteLink("hi", "Kora", "https://k/i/x", "98765 43210"), /^https:\/\/wa\.me\/919876543210\?text=/);
  const t = newToken(); assert.ok(validToken(t)); assert.ok(!validToken("short")); assert.ok(!validToken("x".repeat(30) + "<"));
});

/* ---------- canvas ---------- */
test("canvas shows only approved decisions and escapes everything", () => {
  const s = base({ artifacts: [locked("idea_card", "spark", { ...idea, offer: "<script>alert(1)</script> sarees" }), { id: "d", kind: "brand_story", stage: "story", version: 1, status: "draft", value: { ...story, one_liner: "DRAFT ONLY" } }] });
  const html = renderCanvas(s, new Date("2027-01-15"));
  assert.ok(!html.includes("<script>alert")); assert.ok(html.includes("&lt;script&gt;")); assert.ok(!html.includes("DRAFT ONLY")); assert.ok(html.includes("2027-01-15"));
});
test("canvas uses the venture's script font", () => {
  const html = renderCanvas(base({ venture: { id: "11111111-1111-1111-1111-111111111111", name: "କୋରା", language: "or", stage: "spark" } }));
  assert.ok(html.includes("Noto Sans Oriya")); assert.ok(html.includes('lang="or"'));
});
test("view: ledger, riskiest and plan meter", () => {
  const s = base({ assumptions: [{ id: "a1", category: "price", claim: "₹2,500", impact: 5 }], evidence: [ev("conversation", "supports", "interview:1")] });
  const v = view(s, ENTITLEMENTS.pass, 12.345);
  assert.equal(v.ledger[0].confidence.real, 1); assert.equal(v.riskiest[0].id, "a1"); assert.equal(v.plan.spentInr, 12.35); assert.equal(v.journey.length, 5);
});

/* ---------- cost: a full Idea Pass stays under its cap ---------- */
test("a heavy Idea Pass run costs under ₹650 of AI, worst case", () => {
  // every step drafted more than once, every draft retried once, the critic on every big decision twice,
  // prompts at their largest (80 interview quotes ≈ 30,000 characters), and 20 interviews of 9 thirty-second answers
  const plan: [string, number, number][] = [ // step, drafts, prompt characters
    ["idea_card", 3, 6000], ["interview_guide", 4, 8000], ["empathy_map", 3, 30000], ["problem_statement", 3, 24000],
    ["concepts", 3, 16000], ["brand_story", 4, 16000], ["messaging_house", 3, 14000],
  ];
  let inr = 0;
  for (const [k, drafts, chars] of plan) { const st = STEPS[k]; const b = st.build(base(), {}); const r = ROUTES[st.task]; inr += drafts * 1.5 * worstCase(r.primary, chars + b.system.length, b.maxTokens); }
  inr += 4 * 2 * worstCase(ROUTES.critic.primary, 20000, 700);
  inr += 20 * 9 * 0.5 * STT_INR_PER_MIN;
  assert.ok(inr < ENTITLEMENTS.pass.costCapInr, `worst case ₹${inr.toFixed(0)}`);
  console.log(`    worst-case Idea Pass AI cost ≈ ₹${inr.toFixed(0)} (cap ₹${ENTITLEMENTS.pass.costCapInr}, price ₹1,999)`);
});

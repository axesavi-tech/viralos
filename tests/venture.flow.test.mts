/* Release 1 end to end on the server side: a founder takes one idea from Spark to an approved story, through the real
   store logic (plans, critic-before-lock, ledger updates, exit tests, cost logging), with a fake database and a fake
   model. The database rules themselves are tested in tests/db/r1-venture.test.sql. */
process.env.VX_ENCRYPTION_KEY ||= "b".repeat(64);
import { test } from "node:test";
import assert from "node:assert/strict";
import * as store from "../lib/venture/store.ts";
import { openFor } from "../lib/venture/seal.ts";
import { STEPS } from "../lib/venture/method.ts";

import { WS, OUT, gen, setup, future } from "./helpers/ventureFakes.mts";
store.useGenerator(gen);

async function draftCriticLock(c: any, vid: string, step: string, input: any = {}, reason = "We heard this from customers directly") {
  const r = await store.runStep(c, vid, step, input);
  assert.deepEqual(r.problems, [], step);
  if (store.BIG_DECISIONS.includes(STEPS[step].kind)) await store.critique(c, vid, r.artifact.id);
  await store.lock(c, vid, r.artifact.id, { reason });
  return r;
}

test("free Spark: a founder can start, but Ideate needs an Idea Pass", async () => {
  const { c } = setup();
  const v = await store.createVenture(c, "Kora", "en");
  await assert.rejects(store.createVenture(c, "Second idea", "en"), /Idea Pass/);
  await assert.rejects(store.runStep(c, v.id, "concepts"), /Idea Pass/);
});

test("big decisions need the critic and a reason before they lock", async () => {
  const { c, db } = setup();
  const v = await store.createVenture(c, "Kora", "en");
  const r = await store.runStep(c, v.id, "idea_card", { idea: "Sarees for teachers" });
  await assert.rejects(store.lock(c, v.id, r.artifact.id, { reason: "because" }), /critic first/);
  await store.critique(c, v.id, r.artifact.id);
  await assert.rejects(store.lock(c, v.id, r.artifact.id, { reason: "ok" }), /why you are going ahead/);
  await store.lock(c, v.id, r.artifact.id, { reason: "Weaver contacts and teacher friends asked for it" });
  assert.equal(db.tables.vx_assumptions.length, 3, "the card's assumptions enter the ledger");
  const d = db.tables.vx_decisions[0]; const body = openFor(v.id, d.body);
  assert.equal(body.critic.objection, "Teachers may not pay ₹2,500"); assert.match(body.reason, /Weaver/);
  assert.ok(db.tables.vx_model_calls.every((m: any) => m.cost_inr > 0 && m.venture_id === v.id), "every call is priced and tied to the venture");
  assert.ok(db.tables.vx_artifacts.every((a: any) => a.body.startsWith("v1.")), "artifacts are sealed");
});

test("an edited draft is validated, saved as a new version and locked", async () => {
  const { c, db } = setup();
  const v = await store.createVenture(c, "Kora", "en");
  const r = await store.runStep(c, v.id, "idea_card", { idea: "x" });
  await store.critique(c, v.id, r.artifact.id);
  await assert.rejects(store.lock(c, v.id, r.artifact.id, { reason: "my own words matter", edited: { ...OUT.idea_card, customer: "Everyone" } }), /too broad/);
  await store.lock(c, v.id, r.artifact.id, { reason: "my own words matter", edited: { ...OUT.idea_card, offer: "Cotton sarees for the school day" } });
  const cards = db.tables.vx_artifacts.filter((a: any) => a.kind === "idea_card");
  assert.equal(cards.length, 2); assert.equal(cards[1].source, "ai_edited"); assert.equal(openFor(v.id, cards[1].body).offer, "Cotton sarees for the school day");
});

test("Idea Pass journey: Spark → Empathise → Define → Ideate → Story, gated by exit tests", async () => {
  const { c, db } = setup();
  db.tables.vx_venture_passes = [{ id: "pass1", workspace_id: WS, venture_id: null, expires_at: null }];
  const first = await store.createVenture(c, "Other idea", "en"); // uses the free slot
  const v = await store.createVenture(c, "Kora", "en");           // over the plan: the Idea Pass attaches
  assert.equal(v.pass_id, "pass1"); assert.ok(first.id);

  await draftCriticLock(c, v.id, "idea_card", { idea: "Sarees for teachers" });
  assert.equal((await store.advance(c, v.id)).stage, "empathise");

  await draftCriticLock(c, v.id, "interview_guide", { language: "en" });
  await assert.rejects(store.advance(c, v.id), /5 real conversations/);
  // five respondents answer (the public route writes through vx_interview_answer; here directly)
  db.tables.vx_interviews = []; db.tables.vx_interview_answers = [];
  for (let n = 1; n <= 5; n++) {
    db.tables.vx_interviews.push({ id: "iv" + n, venture_id: v.id, workspace_id: WS, label: "R" + n, language: "en", status: "done", created_at: String(n) });
    db.tables.vx_interview_answers.push({ interview_id: "iv" + n, question: 0, kind: "voice", transcript: (await import("../lib/venture/seal.ts")).sealFor(v.id, "My saree was creased by lunch, every single day."), created_at: String(n) });
  }
  await draftCriticLock(c, v.id, "empathy_map");
  const ev = db.tables.vx_evidence.filter((e: any) => e.level === "conversation");
  assert.equal(ev.length, 3, "R1-R3 support the creasing assumption"); assert.ok(ev.every((e: any) => e.source_ref.startsWith("interview:iv")));
  assert.equal((await store.advance(c, v.id)).stage, "define");

  await draftCriticLock(c, v.id, "problem_statement");
  assert.equal(db.tables.vx_assumptions.length, 5, "two new risky assumptions, the duplicate price claim is not added twice");
  assert.equal((await store.advance(c, v.id)).stage, "ideate");

  const cs = await store.runStep(c, v.id, "concepts");
  await assert.rejects(store.chooseConcept(c, v.id, cs.artifact.id, "Nope", "a good reason here"), /Pick one/);
  const ch = await store.chooseConcept(c, v.id, cs.artifact.id, "School Edit", "Teachers told us price matters most");
  await store.critique(c, v.id, ch.draft.id);
  await store.lock(c, v.id, ch.draft.id, { reason: "Cheapest to test with pre-orders" });
  assert.equal((await store.advance(c, v.id)).stage, "story");

  await draftCriticLock(c, v.id, "brand_story", { origin: "My aunt wove these" });
  await draftCriticLock(c, v.id, "messaging_house");
  await assert.rejects(store.advance(c, v.id), /repeat it back/);
  const storyA = db.tables.vx_assumptions.find((a: any) => a.category === "story");
  for (const p of ["asha", "ravi", "meena", "joseph", "farah"]) await store.addEvidence(c, v.id, { assumption_id: storyA.id, level: "conversation", direction: "supports", note: "Said it back: sarees for the school day", person: p });
  const done = await store.advance(c, v.id);
  assert.equal(done.done, true, "Story is the last stage of Release 1");

  const state = await store.loadState(c, v.id);
  assert.equal(state.raw.decisions.length, 7, "card, guide, empathy map, problem, concept, story, messaging");
  const spend = db.tables.vx_model_calls.filter((m: any) => m.venture_id === v.id).reduce((n: number, m: any) => n + m.cost_inr, 0);
  assert.ok(spend < 650, `journey cost ₹${spend.toFixed(2)}`);
});

test("hand-logged evidence: no sales by hand, a conversation needs a person", async () => {
  const { c } = setup();
  const v = await store.createVenture(c, "Kora", "en");
  await assert.rejects(store.addEvidence(c, v.id, { level: "sales", direction: "supports", note: "We sold 200 sarees" }), /come from your store/);
  await assert.rejects(store.addEvidence(c, v.id, { level: "conversation", direction: "supports", note: "She loved it a lot" }), /Name or label/);
  await store.addEvidence(c, v.id, { level: "desk", direction: "supports", note: "Census: 1.2 million women teachers in Maharashtra (to check)" });
});

test("the venture's cost cap stops drafting", async () => {
  const { c, db } = setup();
  const v = await store.createVenture(c, "Kora", "en");
  db.tables.vx_model_calls = [{ venture_id: v.id, cost_inr: 59.99 }];
  await assert.rejects(store.runStep(c, v.id, "idea_card", { idea: "x" }), /AI budget/);
});

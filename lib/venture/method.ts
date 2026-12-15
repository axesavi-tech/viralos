/* The Kathavi Method: each stage applies named design-thinking and storytelling techniques, writes an artifact the
   founder keeps, and closes only when its exit test passes. This file holds the prompts, the validators that check what
   a model returns, and the exit tests. Pure: no I/O. */
import { LANGUAGES, scriptMix, type LangCode } from "@/lib/lang";
import { confidence, riskiest, REAL, CATEGORIES, type Stage, type Assumption, type Evidence, type Category } from "./core";

export type ArtifactRow = { id?: string; kind: string; stage: Stage; version: number; status: "draft" | "locked" | "rejected"; value: any };
export type InterviewRow = { id: string; label: string; language: LangCode; status: string; answers: { question: number; transcript: string; kind: "voice" | "text" }[] };
export type VentureState = {
  venture: { id: string; name: string; language: LangCode; stage: Stage };
  artifacts: ArtifactRow[];
  assumptions: Assumption[];
  evidence: (Evidence & { note?: string })[];
  interviews: InterviewRow[];
};

export const locked = (s: VentureState, kind: string) => s.artifacts.filter((a) => a.kind === kind && a.status === "locked").sort((a, b) => b.version - a.version)[0]?.value ?? null;
export const latest = (s: VentureState, kind: string) => s.artifacts.filter((a) => a.kind === kind && a.status !== "rejected").sort((a, b) => b.version - a.version)[0] ?? null;

/* ---------- shared prompt rules ---------- */
const RULES = `Rules you never break:
- Use only what the founder said, the interview quotes and the evidence given here. Never invent statistics, quotes, customers, competitors' numbers or research.
- When something is not known, say so in the "unknowns" field instead of guessing.
- Write for an Indian founder: plain words, short sentences, rupees for money, Indian context where it fits.
- Return one JSON object only, no prose before or after it.`;
const langLine = (l: LangCode) => l === "en" ? "Write in clear Indian English." : `Write every customer-facing sentence in ${LANGUAGES[l].name} (${LANGUAGES[l].native}), in its own script, the way people really speak it; keep brand and product names as they are.`;

function facts(s: VentureState, opts: { quotes?: number } = {}) {
  const out: string[] = [`Venture: ${s.venture.name}`];
  const card = locked(s, "idea_card"); if (card) out.push(`Idea card (founder approved): ${JSON.stringify(card)}`);
  const ps = locked(s, "problem_statement"); if (ps) out.push(`Problem statement (founder approved): ${JSON.stringify({ pov: ps.pov, hmw: ps.hmw, jobs: ps.jobs })}`);
  const em = locked(s, "empathy_map") || latest(s, "empathy_map")?.value; if (em) out.push(`Empathy map: ${JSON.stringify({ needs: em.needs, pains: em.pains, gains: em.gains })}`);
  const cs = locked(s, "concept_choice"); if (cs) out.push(`Chosen concept (founder approved): ${JSON.stringify(cs)}`);
  if (s.assumptions.length) out.push("Evidence Ledger:\n" + s.assumptions.map((a) => {
    const c = confidence(s.evidence.filter((e) => e.assumption_id === a.id));
    return `- [${a.category}, impact ${a.impact}/5] ${a.claim} → ${c.verdict} (strongest: ${c.level}, ${c.sources} real sources)`;
  }).join("\n"));
  const q = quotes(s).slice(0, opts.quotes ?? 40);
  if (q.length) out.push("Real interview quotes (verbatim, translated where marked):\n" + q.map((x) => `- "${x.text}" (${x.label}, Q${x.question + 1})`).join("\n"));
  return out.join("\n\n");
}
export function quotes(s: VentureState) {
  return s.interviews.flatMap((iv) => iv.answers.filter((a) => a.transcript.trim()).map((a) => ({ text: a.transcript.trim().slice(0, 600), label: iv.label, question: a.question, interview: iv.id })));
}

/* ---------- validation helpers ---------- */
type V = { value: any; problems: string[] };
const str = (o: any, k: string, max: number, p: string[], required = true) => {
  const v = typeof o?.[k] === "string" ? o[k].trim() : "";
  if (!v && required) p.push(`${k} is missing`);
  if (v.length > max) p.push(`${k} is longer than ${max} characters`);
  return v.slice(0, max);
};
const list = (o: any, k: string, min: number, max: number, p: string[], itemMax = 300) => {
  const v = Array.isArray(o?.[k]) ? o[k] : [];
  if (v.length < min) p.push(`${k} needs at least ${min}`);
  return v.slice(0, max).map((x: any) => (typeof x === "string" ? x.trim().slice(0, itemMax) : x));
};
function scriptCheck(l: LangCode, texts: string[], p: string[], keep: string[] = []) {
  if (l === "en" || l === "hi-Latn") return;
  const want = LANGUAGES[l].script;
  const mix = scriptMix(texts.join(" "), keep);
  if (!mix.total || (mix.counts[want] ?? 0) / mix.total < 0.6) p.push(`text is not mainly in ${LANGUAGES[l].name} script`);
}
const assumptionsOut = (o: any, p: string[]) => (Array.isArray(o?.assumptions) ? o.assumptions : []).slice(0, 12)
  .map((a: any) => ({ category: CATEGORIES.includes(a?.category) ? a.category as Category : "other", claim: String(a?.claim || "").trim().slice(0, 300), impact: Math.max(1, Math.min(5, Math.round(Number(a?.impact) || 3))) }))
  .filter((a: any) => a.claim.length >= 8);

/* ---------- the steps ---------- */
export type Step = {
  key: string; stage: Stage; kind: string; task: string;
  title: string; method: string;
  build(s: VentureState, input: Record<string, any>): { system: string; prompt: string; maxTokens: number };
  validate(o: any, s: VentureState, input: Record<string, any>): V;
};

export const STEPS: Record<string, Step> = {
  idea_card: {
    key: "idea_card", stage: "spark", kind: "idea_card", task: "spark_draft", title: "Idea card",
    method: "Idea one-liner and founder-fit questions",
    build: (s, input) => ({
      maxTokens: 1500,
      system: `You are Kathavi's strategist helping a founder sharpen a raw idea into a testable hypothesis.\n${RULES}`,
      prompt: `${langLine(s.venture.language)}\nThe founder's idea, in their words:\n"""${String(input.idea || "").slice(0, 3000)}"""\n${input.context ? `More context from the founder:\n"""${String(input.context).slice(0, 2000)}"""\n` : ""}
Turn it into an idea card. Each of customer, problem and offer is ONE line a stranger would understand. Name the customer specifically (who, where, life stage), not "everyone".
List the beliefs this idea rests on as assumptions to test, with impact 1-5 (5 = the idea dies if wrong).
JSON shape: {"customer":"","problem":"","offer":"","why_now":"","founder_fit":"","unknowns":[""],"assumptions":[{"category":"customer|problem|solution|price|channel|story|other","claim":"","impact":1}]}`,
    }),
    validate: (o, s) => {
      const p: string[] = [];
      const v = { customer: str(o, "customer", 200, p), problem: str(o, "problem", 200, p), offer: str(o, "offer", 200, p), why_now: str(o, "why_now", 300, p, false), founder_fit: str(o, "founder_fit", 300, p, false), unknowns: list(o, "unknowns", 0, 8, p, 200), assumptions: assumptionsOut(o, p) };
      if (v.assumptions.length < 3) p.push("needs at least 3 assumptions to test");
      if (/\beveryone\b|\banyone\b|all (people|women|men|customers)/i.test(v.customer)) p.push("customer is too broad");
      scriptCheck(s.venture.language, [v.customer, v.problem, v.offer], p, [s.venture.name]);
      return { value: v, problems: p };
    },
  },

  interview_guide: {
    key: "interview_guide", stage: "empathise", kind: "interview_guide", task: "guide_write", title: "Interview guide",
    method: "Mom Test interview rules and jobs-to-be-done",
    build: (s, input) => {
      const l: LangCode = input.language || s.venture.language;
      return {
        maxTokens: 2200,
        system: `You are Kathavi's customer researcher. You write interview guides that follow the Mom Test: ask about the person's life and past behaviour, never about the founder's idea; no hypothetical "would you buy" questions; specifics, not opinions; ask what they did last time and what it cost them.\n${RULES}`,
        prompt: `${langLine(l)}\nThe respondent answers on their phone by voice note or text, alone, without an interviewer. Each answer can be up to 30 seconds of speech, so each question must be easy to answer out loud.\n\n${facts(s, { quotes: 0 })}\n\n${input.focus ? `The founder wants to learn especially: ${String(input.focus).slice(0, 500)}\n` : ""}
Write 6 to 9 questions in the order a real conversation would flow: their current situation, the last time the problem happened, what they tried, what it cost, what they wish were different. Add at most one question near the end that tells the founder's story in one line and asks the respondent to say in their own words what it means to them (a story check), and mark it with "story_check": true.
"why" says, in ${s.venture.language === "en" ? "English" : LANGUAGES[s.venture.language].name}, which assumption the question tests, for the founder only.
JSON shape: {"intro":"a warm 2-line greeting that says who is asking and that there are no right answers","questions":[{"q":"","why":"","story_check":false}],"closing":"thank-you line"}`,
      };
    },
    validate: (o, s, input) => {
      const p: string[] = []; const l: LangCode = input.language || s.venture.language;
      const qs = list(o, "questions", 5, 10, p).map((q: any) => ({ q: String(q?.q || "").trim().slice(0, 300), why: String(q?.why || "").trim().slice(0, 200), story_check: !!q?.story_check })).filter((q: any) => q.q);
      if (qs.length < 5) p.push("needs at least 5 questions");
      const bad = qs.filter((q: any) => /would you (buy|pay|use)|will you buy|do you like (this|my|our)|kya aap khareedenge/i.test(q.q));
      if (bad.length) p.push(`hypothetical or leading question: "${bad[0].q}"`);
      if (qs.filter((q: any) => q.story_check).length > 1) p.push("only one story-check question");
      const v = { language: l, intro: str(o, "intro", 400, p), questions: qs, closing: str(o, "closing", 300, p) };
      scriptCheck(l, [v.intro, ...qs.map((q: any) => q.q)], p, [s.venture.name]);
      return { value: v, problems: p };
    },
  },

  empathy_map: {
    key: "empathy_map", stage: "empathise", kind: "empathy_map", task: "interview_analyse", title: "Empathy map",
    method: "Empathy map, quote clustering into needs",
    build: (s) => ({
      maxTokens: 2600,
      system: `You are Kathavi's research analyst. You cluster real interview answers into needs, using only the quotes given. Quote people exactly; when a quote is not in English, give the original and an English gloss.\n${RULES}`,
      prompt: `${langLine(s.venture.language)} (Quotes stay in the language they were said in.)\n\n${facts(s, { quotes: 80 })}\n
Build an empathy map and cluster the quotes into needs. A need is backed only by quotes listed under it; "count" is how many different respondents said it. Then say, for each assumption in the ledger, whether these conversations support it, contradict it or say nothing; cite the respondent labels.
JSON shape: {"says":[""],"does":[""],"thinks":[""],"feels":[""],"pains":[""],"gains":[""],"needs":[{"need":"","count":1,"quotes":[{"text":"","gloss":"","who":""}]}],"surprises":[""],"assumption_checks":[{"claim":"exact claim text from the ledger","direction":"supports|contradicts|mixed|silent","who":[""],"why":""}],"unknowns":[""]}`,
    }),
    validate: (o, s) => {
      const p: string[] = [];
      const known = new Set(quotes(s).map((q) => q.label));
      const needs = list(o, "needs", 1, 10, p).map((n: any) => ({ need: String(n?.need || "").slice(0, 200), count: Math.max(0, Math.round(Number(n?.count) || 0)), quotes: (Array.isArray(n?.quotes) ? n.quotes : []).slice(0, 6).map((q: any) => ({ text: String(q?.text || "").slice(0, 600), gloss: String(q?.gloss || "").slice(0, 600), who: String(q?.who || "").slice(0, 60) })) }));
      const all = quotes(s).map((q) => q.text.replace(/\s+/g, " ").toLowerCase());
      for (const n of needs) {
        n.quotes = n.quotes.filter((q: any) => { const t = q.text.replace(/\s+/g, " ").toLowerCase().replace(/^["“]|["”]$/g, "").slice(0, 60); return t.length >= 4 && all.some((x) => x.includes(t)); });
        const people = new Set(n.quotes.map((q: any) => q.who).filter((w: string) => known.has(w)));
        n.count = Math.min(n.count, people.size || n.quotes.length);
      }
      const kept = needs.filter((n: any) => n.quotes.length);
      if (needs.length && !kept.length) p.push("no need is backed by a real quote");
      const checks = (Array.isArray(o?.assumption_checks) ? o.assumption_checks : []).slice(0, 20).map((c: any) => ({ claim: String(c?.claim || "").slice(0, 300), direction: ["supports", "contradicts", "mixed", "silent"].includes(c?.direction) ? c.direction : "silent", who: (Array.isArray(c?.who) ? c.who : []).map(String).filter((w: string) => known.has(w)).slice(0, 20), why: String(c?.why || "").slice(0, 300) }));
      const arr = (k: string) => list(o, k, 0, 8, p, 240);
      return { value: { says: arr("says"), does: arr("does"), thinks: arr("thinks"), feels: arr("feels"), pains: arr("pains"), gains: arr("gains"), needs: kept, surprises: arr("surprises"), assumption_checks: checks, unknowns: arr("unknowns") }, problems: p };
    },
  },

  problem_statement: {
    key: "problem_statement", stage: "define", kind: "problem_statement", task: "define_draft", title: "Problem statement",
    method: "Point-of-view statement, How Might We, jobs-to-be-done, assumption map",
    build: (s) => ({
      maxTokens: 1800,
      system: `You are Kathavi's lead strategist. You define the problem worth solving from real customer evidence, in the customer's words.\n${RULES}`,
      prompt: `${langLine(s.venture.language)}\n\n${facts(s, { quotes: 50 })}\n
Write: a point-of-view statement ("[specific customer] needs a way to [need] because [insight from the quotes]"); 3 to 5 "How might we" questions, from narrow to bold; 1 to 3 jobs-to-be-done ("When [situation], I want to [motivation], so I can [outcome]"); and the riskiest assumptions still standing, high impact and weak evidence first. Say which quotes or evidence back the insight; if the evidence is thin, say so in "unknowns".
JSON shape: {"pov":"","insight_backed_by":[""],"hmw":[""],"jobs":[{"situation":"","motivation":"","outcome":""}],"risky_assumptions":[{"category":"customer|problem|solution|price|channel|story|other","claim":"","impact":1,"evidence_now":""}],"unknowns":[""]}`,
    }),
    validate: (o, s) => {
      const p: string[] = [];
      const jobs = list(o, "jobs", 1, 3, p).map((j: any) => ({ situation: String(j?.situation || "").slice(0, 200), motivation: String(j?.motivation || "").slice(0, 200), outcome: String(j?.outcome || "").slice(0, 200) })).filter((j: any) => j.situation && j.outcome);
      if (!jobs.length) p.push("needs at least one complete job-to-be-done");
      const risky = (Array.isArray(o?.risky_assumptions) ? o.risky_assumptions : []).slice(0, 8).map((a: any) => ({ category: CATEGORIES.includes(a?.category) ? a.category : "other", claim: String(a?.claim || "").slice(0, 300), impact: Math.max(1, Math.min(5, Math.round(Number(a?.impact) || 3))), evidence_now: String(a?.evidence_now || "").slice(0, 200) })).filter((a: any) => a.claim.length >= 8);
      if (risky.length < 3) p.push("needs at least 3 risky assumptions");
      const v = { pov: str(o, "pov", 400, p), insight_backed_by: list(o, "insight_backed_by", 0, 8, p, 200), hmw: list(o, "hmw", 3, 5, p, 200), jobs, risky_assumptions: risky, unknowns: list(o, "unknowns", 0, 8, p, 200) };
      scriptCheck(s.venture.language, [v.pov, ...v.hmw], p, [s.venture.name]);
      return { value: v, problems: p };
    },
  },

  concepts: {
    key: "concepts", stage: "ideate", kind: "concepts", task: "ideate_draft", title: "Concepts",
    method: "Value proposition canvas, SCAMPER, positioning statement, price ladder",
    build: (s, input) => ({
      maxTokens: 2600,
      system: `You are Kathavi's product and brand strategist. You generate genuinely different concepts for the same problem (different customers, offers or business models, not three wordings of one idea).\n${RULES}`,
      prompt: `${langLine(s.venture.language)}\n\n${facts(s, { quotes: 25 })}\n${input.constraints ? `Founder's constraints: ${String(input.constraints).slice(0, 600)}\n` : ""}
Give 3 concepts. For each: a working name; the idea in one line; the value proposition (customer job, pains relieved, gains created); a positioning statement ("For [customer] who [need], [name] is the [category] that [benefit], unlike [alternative they use today]"); a price hypothesis in rupees with the reasoning (anchor it to what customers said they pay today, if they said it); the riskiest thing about it; and the cheapest real test that would prove it.
JSON shape: {"concepts":[{"name":"","idea":"","value_prop":{"job":"","pains_relieved":[""],"gains_created":[""]},"positioning":"","price":{"hypothesis_inr":"","reasoning":""},"riskiest":"","cheapest_test":""}],"unknowns":[""]}`,
    }),
    validate: (o, s) => {
      const p: string[] = [];
      const cs = list(o, "concepts", 2, 3, p).map((c: any) => ({
        name: String(c?.name || "").slice(0, 60), idea: String(c?.idea || "").slice(0, 300),
        value_prop: { job: String(c?.value_prop?.job || "").slice(0, 300), pains_relieved: (c?.value_prop?.pains_relieved || []).slice(0, 5).map((x: any) => String(x).slice(0, 200)), gains_created: (c?.value_prop?.gains_created || []).slice(0, 5).map((x: any) => String(x).slice(0, 200)) },
        positioning: String(c?.positioning || "").slice(0, 400), price: { hypothesis_inr: String(c?.price?.hypothesis_inr || "").slice(0, 80), reasoning: String(c?.price?.reasoning || "").slice(0, 300) },
        riskiest: String(c?.riskiest || "").slice(0, 300), cheapest_test: String(c?.cheapest_test || "").slice(0, 300),
      })).filter((c: any) => c.name && c.idea);
      if (cs.length < 2) p.push("needs 2 or 3 complete concepts");
      const names = new Set(cs.map((c: any) => c.name.toLowerCase())); if (names.size < cs.length) p.push("concept names repeat");
      if (cs.some((c: any) => !c.positioning)) p.push("every concept needs a positioning statement");
      scriptCheck(s.venture.language, cs.flatMap((c: any) => [c.idea, c.positioning]), p, [s.venture.name, ...cs.map((c: any) => c.name)]);
      return { value: { concepts: cs, unknowns: list(o, "unknowns", 0, 8, p, 200) }, problems: p };
    },
  },

  brand_story: {
    key: "brand_story", stage: "story", kind: "brand_story", task: "story_draft", title: "Brand story",
    method: "Customer-as-hero arc with the brand as guide, Pixar story spine, founder origin story, katha tone (rasa)",
    build: (s, input) => ({
      maxTokens: 3000,
      system: `You are Kathavi's storyteller. The customer is the hero and the brand is the guide who has been where they are. You tell true stories: every detail comes from the founder, the chosen concept or the interviews. Indian storytelling can carry it: a clear moral at the end, as in a katha, and one dominant emotional flavour (rasa) chosen to fit the brand.\n${RULES}`,
      prompt: `${langLine(s.venture.language)}\n\n${facts(s, { quotes: 30 })}\n${input.origin ? `The founder's own origin story, in their words:\n"""${String(input.origin).slice(0, 2500)}"""\n` : "The founder has not told their origin story yet: leave origin_story empty and say so in unknowns.\n"}${input.tone ? `Tone the founder wants: ${String(input.tone).slice(0, 200)}\n` : ""}
Write:
1. The hero's arc: who the customer is, what they want, the external problem, how it makes them feel (internal problem), why it is unfair (philosophical problem), how the brand shows empathy and authority, a 3-step plan, the call to action, what is at stake if they do nothing, what success looks like.
2. The story spine in 6 beats: Once upon a time… / Every day… / One day… / Because of that… / Because of that… / Until finally…
3. The founder's origin story in under 120 words, only if they gave it.
4. The rasa (dominant emotion, e.g. shringara, karuna, vira, adbhuta, shanta) and one line on why.
5. The moral of the story in one line, a one-sentence brand story, 5 tagline options, and 5 name options if the working name is weak (otherwise an empty list).
JSON shape: {"hero":{"who":"","wants":""},"problem":{"external":"","internal":"","philosophical":""},"guide":{"empathy":"","authority":""},"plan":["",""],"call_to_action":"","stakes":"","success":"","spine":["","","","","",""],"origin_story":"","rasa":{"name":"","why":""},"moral":"","one_liner":"","taglines":[""],"names":[""],"unknowns":[""]}`,
    }),
    validate: (o, s) => {
      const p: string[] = [];
      const spine = list(o, "spine", 5, 7, p, 300);
      const v = {
        hero: { who: str(o?.hero, "who", 200, p), wants: str(o?.hero, "wants", 200, p) },
        problem: { external: str(o?.problem, "external", 240, p), internal: str(o?.problem, "internal", 240, p), philosophical: str(o?.problem, "philosophical", 240, p, false) },
        guide: { empathy: str(o?.guide, "empathy", 240, p), authority: str(o?.guide, "authority", 240, p, false) },
        plan: list(o, "plan", 2, 4, p, 160), call_to_action: str(o, "call_to_action", 80, p), stakes: str(o, "stakes", 240, p), success: str(o, "success", 240, p),
        spine, origin_story: str(o, "origin_story", 900, p, false), rasa: { name: str(o?.rasa, "name", 30, p), why: str(o?.rasa, "why", 200, p, false) },
        moral: str(o, "moral", 200, p), one_liner: str(o, "one_liner", 220, p), taglines: list(o, "taglines", 3, 6, p, 80), names: list(o, "names", 0, 6, p, 40), unknowns: list(o, "unknowns", 0, 8, p, 200),
      };
      if (v.origin_story && v.origin_story.split(/\s+/).length > 160) p.push("origin story is longer than 120 words");
      scriptCheck(s.venture.language, [v.one_liner, v.moral, ...spine], p, [s.venture.name]);
      return { value: v, problems: p };
    },
  },

  messaging_house: {
    key: "messaging_house", stage: "story", kind: "messaging_house", task: "story_draft", title: "Messaging house",
    method: "Messaging house: umbrella promise, pillars, proof",
    build: (s) => {
      const story = locked(s, "brand_story") || latest(s, "brand_story")?.value;
      return {
        maxTokens: 1800,
        system: `You are Kathavi's brand strategist. A messaging house turns the brand story into what every post, page and conversation says.\n${RULES}`,
        prompt: `${langLine(s.venture.language)}\n\n${facts(s, { quotes: 15 })}\n\nBrand story: ${JSON.stringify(story || {})}\n
Write the umbrella promise (one line), 3 pillars each with 2-3 proof points the founder can actually show (if a proof does not exist yet, write it as "to prove: ..."), the voice in 4 adjectives with a "this, not that" for each, and words to always and never use.
JSON shape: {"umbrella":"","pillars":[{"pillar":"","proof":[""]}],"voice":[{"is":"","not":""}],"always_say":[""],"never_say":[""]}`,
      };
    },
    validate: (o, s) => {
      const p: string[] = [];
      const pillars = list(o, "pillars", 2, 4, p).map((x: any) => ({ pillar: String(x?.pillar || "").slice(0, 120), proof: (Array.isArray(x?.proof) ? x.proof : []).slice(0, 4).map((y: any) => String(y).slice(0, 200)) })).filter((x: any) => x.pillar);
      const voice = list(o, "voice", 3, 5, p).map((x: any) => ({ is: String(x?.is || "").slice(0, 40), not: String(x?.not || "").slice(0, 40) })).filter((x: any) => x.is);
      const v = { umbrella: str(o, "umbrella", 160, p), pillars, voice, always_say: list(o, "always_say", 0, 10, p, 40), never_say: list(o, "never_say", 0, 10, p, 40) };
      scriptCheck(s.venture.language, [v.umbrella, ...pillars.map((x: any) => x.pillar)], p, [s.venture.name]);
      return { value: v, problems: p };
    },
  },
};
export const STEPS_BY_STAGE: Record<string, string[]> = {
  spark: ["idea_card"], empathise: ["interview_guide", "empathy_map"], define: ["problem_statement"], ideate: ["concepts"], story: ["brand_story", "messaging_house"],
};

/* ---------- the critic ---------- */
export function criticPrompt(s: VentureState, kind: string, value: any) {
  return {
    maxTokens: 1200,
    system: `You are Kathavi's critic. Your job is to argue against the founder's decision before it is locked, as a sharp, fair investor would. You are specific, never rude, and you never invent facts.\n${RULES}`,
    prompt: `The founder is about to lock this ${kind.replace(/_/g, " ")}:\n${JSON.stringify(value).slice(0, 6000)}\n\n${facts(s, { quotes: 20 })}\n
Give the single strongest case against it (at most 60 words), what evidence would change your mind (at most 40 words), the risk level, and up to 4 short items missing from the Evidence Ledger. Write in the language of the decision.
JSON shape: {"objection":"","would_change_my_mind":"","risk":"low|medium|high","missing_evidence":[""]}`,
  };
}
export function validateCritic(o: any): V {
  const p: string[] = [];
  const v = { objection: str(o, "objection", 500, p), would_change_my_mind: str(o, "would_change_my_mind", 300, p), risk: ["low", "medium", "high"].includes(o?.risk) ? o.risk : "medium", missing_evidence: list(o, "missing_evidence", 0, 6, p, 200) };
  return { value: v, problems: p };
}

/* ---------- exit tests ---------- */
export type Exit = { passed: boolean; checks: { label: string; ok: boolean; detail?: string }[] };
export const realConversations = (s: VentureState) => {
  const done = s.interviews.filter((iv) => iv.answers.some((a) => a.transcript.trim().length >= 10)).length;
  const logged = new Set(s.evidence.filter((e) => e.level === "conversation" && (e.source_ref || "").startsWith("note:")).map((e) => e.source_ref)).size;
  return done + logged;
};
export function exitTest(stage: Stage, s: VentureState): Exit {
  const checks: Exit["checks"] = [];
  const add = (label: string, ok: boolean, detail?: string) => checks.push({ label, ok, detail });
  if (stage === "spark") {
    const c = locked(s, "idea_card");
    add("Idea card approved", !!c);
    add("Customer, problem and offer each in one line", !!(c && c.customer && c.problem && c.offer && [c.customer, c.problem, c.offer].every((x: string) => x.length <= 200)));
    add("At least 3 assumptions to test", s.assumptions.length >= 3, `${s.assumptions.length} logged`);
  } else if (stage === "empathise") {
    const n = realConversations(s);
    add("Interview guide approved", !!locked(s, "interview_guide"));
    add("At least 5 real conversations logged", n >= 5, `${n} so far`);
    add("Empathy map approved", !!locked(s, "empathy_map"));
  } else if (stage === "define") {
    const ps = locked(s, "problem_statement");
    add("Problem statement signed off in the customer's words", !!ps);
    add("Top 3 risky assumptions ranked", riskiest(s.assumptions, s.evidence, 3).length >= 3);
  } else if (stage === "ideate") {
    add("2 or 3 concepts generated", (latest(s, "concepts")?.value?.concepts?.length ?? 0) >= 2);
    const ch = locked(s, "concept_choice");
    add("One concept chosen, with reasons logged", !!(ch && ch.name && ch.reason && String(ch.reason).length >= 10));
  } else if (stage === "story") {
    add("Brand story approved", !!locked(s, "brand_story"));
    add("Messaging house approved", !!locked(s, "messaging_house"));
    const storyIds = new Set(s.assumptions.filter((a) => a.category === "story").map((a) => a.id));
    const backs = new Set(s.evidence.filter((e) => e.assumption_id && storyIds.has(e.assumption_id) && REAL.includes(e.level) && e.direction === "supports").map((e) => e.source_ref || e.id)).size;
    add("Story tested on 5 real people who repeat it back correctly", backs >= 5, `${backs} of 5`);
  } else {
    add(`${stage} arrives in a later release`, false);
  }
  return { passed: checks.every((c) => c.ok), checks };
}

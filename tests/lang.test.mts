import { test } from "node:test";
import assert from "node:assert/strict";
const G = await import("../lib/lang.ts");

const SAMPLES: Record<string, string> = {
  "hi-Latn": "Is Diwali apna look ready hai? Haath se bani saree, sirf aapke liye.",
  hi: "दिवाली की रौनक, हाथ से बुनी साड़ी के साथ।",
  mr: "दिवाळीच्या शुभेच्छा! हातमागावर विणलेली साडी.",
  ta: "தீபாவளி வாழ்த்துகள்! கைத்தறி புடவை.",
  te: "దీపావళి శుభాకాంక్షలు! చేనేత చీర.",
  bn: "শুভ দীপাবলি! হাতে বোনা শাড়ি।",
  or: "ଶୁଭ ଦୀପାବଳି! ହାତ ବୁଣା ସମ୍ବଲପୁରୀ ଶାଢ଼ୀ।",
  kn: "ದೀಪಾವಳಿಯ ಶುಭಾಶಯಗಳು! ಕೈಮಗ್ಗದ ಸೀರೆ.",
  gu: "દિવાળીની શુભેચ્છા! હાથવણાટની સાડી.",
};

test("all nine Indian languages are registered with a script, fonts and a voice", () => {
  assert.deepEqual([...G.INDIAN].sort(), ["bn", "gu", "hi", "hi-Latn", "kn", "mr", "or", "ta", "te"]);
  for (const c of G.INDIAN) { const L = G.LANGUAGES[c]; assert.ok(L.native && L.register && L.fonts.sans && L.fonts.serif, c); }
});

for (const [code, text] of Object.entries(SAMPLES)) {
  test(`native copy passes in ${code}`, () => {
    assert.deepEqual(G.checkCopy(code as any, { headline: text.split(/[!?।.]/)[0], caption: text, cta: "", hashtags: ["#Kathavi"] }, ["Iraaya"]), []);
  });
}

test("each sample is detected as its own script", () => {
  const want: Record<string, string> = { hi: "Devanagari", mr: "Devanagari", ta: "Tamil", te: "Telugu", bn: "Bengali", or: "Oriya", kn: "Kannada", gu: "Gujarati", "hi-Latn": "Latin" };
  for (const [c, s] of Object.entries(want)) { const { counts, total } = G.scriptMix(SAMPLES[c]); assert.ok((counts as any)[s] / total > 0.95, c); }
});

test("Odia copy handed in as Bengali is caught (look-alike scripts)", () => {
  const p = G.checkCopy("bn", { headline: "ଶୁଭ ଦୀପାବଳି", caption: SAMPLES.or });
  assert.ok(p.some((x) => /Bengali script/.test(x.issue)), JSON.stringify(p));
});

test("brand names in English letters are allowed inside native copy", () => {
  assert.deepEqual(G.checkCopy("hi", { headline: "Iraaya की दिवाली", caption: "Iraaya की हाथ से बुनी साड़ियाँ, आपके त्योहार के लिए।" }, ["Iraaya"]), []);
  assert.ok(G.checkCopy("hi", { headline: "Iraaya Diwali Edit", caption: "Handwoven sarees for your festive season, by Iraaya." }, ["Iraaya"]).length > 0, "English passed off as Hindi");
});

test("Hinglish: Devanagari and plain English are both rejected", () => {
  assert.ok(G.checkCopy("hi-Latn", { headline: "दिवाली look", caption: "दिवाली का look ready है" }).some((p) => /non-Latin/.test(p.issue)));
  assert.ok(G.checkCopy("hi-Latn", { headline: "Diwali edit", caption: "Discover handwoven sarees made for the festive season, crafted slowly by master weavers." }).some((p) => /plain English/.test(p.issue)));
});

test("limits are counted in visible characters, and hashtags are checked", () => {
  assert.equal(G.graphemes("दिवाली"), 3); assert.equal("दिवाली".length, 6);
  assert.ok(G.checkCopy("hi", { headline: "दि".repeat(71), caption: SAMPLES.hi }).some((p) => p.field === "headline" && /too long/.test(p.issue)));
  assert.deepEqual(G.checkCopy("hi", { headline: "दि".repeat(70), caption: SAMPLES.hi }), []);
  assert.ok(G.checkCopy("ta", { headline: "x", caption: SAMPLES.ta, hashtags: ["#தீபாவளி", "#hand woven"] }).some((p) => p.field === "hashtags"));
  assert.ok(G.checkCopy("ta", { headline: "தீபாவளி", caption: SAMPLES.ta, hashtags: Array.from({ length: 31 }, (_, i) => "#t" + i) }).some((p) => /30 hashtags/.test(p.issue)));
  assert.deepEqual(G.checkCopy("ta", { headline: "தீபாவளி", caption: SAMPLES.ta, hashtags: ["#தீபாவளி", "#Handloom_India"] }), [], "hashtags in the language's script are fine");
});

test("brand terms used in the source must survive verbatim", () => {
  const src = { headline: "Iraaya Diwali Edit", caption: "The Kalinga Rani saree by Iraaya." };
  assert.deepEqual(G.keptTerms(src, { headline: "Iraaya दिवाली", caption: "Iraaya की Kalinga Rani साड़ी।" }, ["Iraaya", "Kalinga Rani", "Unused"]), []);
  assert.deepEqual(G.keptTerms(src, { headline: "इराया दिवाली", caption: "इराया की कलिंग रानी साड़ी।" }, ["Iraaya", "Kalinga Rani"]).length, 2);
});

test("the transcreation prompt carries every language, the kept terms and last attempt's fixes", () => {
  const t = G.transcreatePrompt({ source: { headline: "Woven for Diwali", caption: "x" }, from: "en", to: ["or", "hi-Latn"], brand: "Iraaya", keep: ["Iraaya", "Kalinga Rani"], occasion: "Diwali 2027" },
    { or: [{ field: "caption", issue: "only 40% in Oriya script" }] });
  assert.match(t, /"or" = Odia \(ଓଡ଼ିଆ\), Oriya script/);
  assert.match(t, /"hi-Latn" = Hinglish/);
  assert.match(t, /"Iraaya", "Kalinga Rani"/);
  assert.match(t, /FIX FROM LAST ATTEMPT: caption: only 40% in Oriya script/);
  assert.match(t, /exactly these keys: "or", "hi-Latn"/);
});

test("sentences split on the danda for Hindi, Bengali and Odia", () => {
  assert.deepEqual(G.sentences("hi", "पहला वाक्य। दूसरा वाक्य! तीसरा?"), ["पहला वाक्य।", "दूसरा वाक्य!", "तीसरा?"]);
  assert.deepEqual(G.sentences("or", "ପ୍ରଥମ। ଦ୍ୱିତୀୟ।"), ["ପ୍ରଥମ।", "ଦ୍ୱିତୀୟ।"]);
});

test("font stacks keep the template's typeface and add the right Indian script", () => {
  assert.equal(G.fontStack("or", "serif", "Cormorant Garamond"), '"Cormorant Garamond", "Noto Serif Oriya", "Noto Sans Oriya", serif');
  assert.equal(G.fontStack("ta", "sans"), '"Noto Sans Tamil", "Noto Sans Tamil", sans-serif');
});

test("voice: Eleven v3 with the language code for every Indian language", () => {
  for (const c of G.INDIAN) { const v = G.voiceFor(c); assert.equal(v.model, "eleven_v3", c); }
  assert.equal(G.voiceFor("or").languageCode, "or");
  assert.equal(G.voiceFor("hi-Latn").languageCode, null, "Hinglish: let the model detect");
});

test("transcreation: parallel per language, one corrected retry, bad JSON never shown as copy", async () => {
  const T = await import("../lib/transcreate.ts");
  const seen: string[] = [];
  const write = async (prompt: string) => {
    seen.push(prompt);
    const lang = prompt.match(/exactly these keys: "([^"]+)"/)![1];
    const retry = /FIX FROM LAST ATTEMPT/.test(prompt);
    if (lang === "or") return retry ? JSON.stringify({ or: { headline: "Iraaya ଦୀପାବଳି", caption: "ଶୁଭ ଦୀପାବଳି! Iraaya ର ହାତ ବୁଣା ସମ୍ବଲପୁରୀ ଶାଢ଼ୀ।", cta: "ଦେଖନ୍ତୁ", hashtags: ["#Iraaya"] } })
      : JSON.stringify({ or: { headline: "Iraaya Diwali", caption: "Happy Diwali from Iraaya, handwoven sarees.", cta: "Shop" } }); // English: must be caught and retried
    if (lang === "hi") return "Sorry, I cannot help with that."; // never valid
    return JSON.stringify({ [lang]: { headline: "Iraaya दिवाली", caption: "शुभ दीपावली! Iraaya की हाथ से बुनी साड़ियाँ।", cta: "देखें", hashtags: ["#Iraaya"] } });
  };
  const r = await T.transcreate({ source: { headline: "Iraaya Diwali", caption: "Happy Diwali from Iraaya." }, from: "en", to: ["or", "hi", "mr"], brand: "Iraaya", keep: ["Iraaya"] }, write);
  const by = Object.fromEntries(r.map((x) => [x.language, x]));
  assert.equal(by.or.problems.length, 0); assert.equal(by.or.attempts, 2); assert.match(by.or.copy!.caption!, /ସମ୍ବଲପୁରୀ/);
  assert.equal(by.hi.copy, null); assert.equal(by.hi.attempts, 2); assert.ok(by.hi.problems.length);
  assert.equal(by.mr.attempts, 1); assert.equal(by.mr.problems.length, 0, "Devanagari is the right script for Marathi");
  assert.ok(seen.some((p) => /"or".*FIX FROM LAST ATTEMPT: .*Oriya script/s.test(p)), "the retry tells the writer what to fix");
});

test("transcreation: a dropped brand name is caught", async () => {
  const T = await import("../lib/transcreate.ts");
  const r = await T.transcreate({ source: { headline: "Iraaya", caption: "By Iraaya." }, from: "en", to: ["hi"], brand: "Iraaya", keep: ["Iraaya"] },
    async () => JSON.stringify({ hi: { headline: "इराया", caption: "इराया की साड़ियाँ।" } }), 1);
  assert.ok(r[0].problems.some((p) => /must stay exactly/.test(p.issue)));
});

test("transcreation: no retry starts unless 8 s are left inside the 27 s budget", async () => {
  const T = await import("../lib/transcreate.ts");
  let clock = 0; const timeouts: number[] = [];
  const write = async (_p: string, t: number) => { timeouts.push(t); clock += 21_000; return JSON.stringify({ hi: { headline: "Iraaya Diwali", caption: "Plain English, wrong language." } }); };
  const r = await T.transcreate({ source: { headline: "Iraaya", caption: "x" }, from: "en", to: ["hi"], brand: "Iraaya", keep: [] }, write, 2, 27_000, () => clock);
  assert.equal(r[0].attempts, 1, "after a 21 s attempt only 6 s remain: no retry");
  assert.ok(r[0].problems.length > 0);
  assert.equal(timeouts[0], 20_000, "each call is capped at 20 s");
});

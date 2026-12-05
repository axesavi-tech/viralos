/* Kathavi "Bharat Voice" (Release 2): nine Indian languages for copy, captions and voice.
 *
 * Pure registry and checks, shared by the API (transcreation, voice) and tests. The rules that matter:
 *  - transcreate, do not translate: idiom, register and festival references native to each language
 *  - the script must be right (Odia in Odia script, Hinglish in Latin letters with real Hindi words)
 *  - brand and product names stay exactly as the brand writes them
 *  - limits are counted in what people see (grapheme clusters), not code units */

export type LangCode = "en" | "hi-Latn" | "hi" | "mr" | "ta" | "te" | "bn" | "or" | "kn" | "gu";
export type Script = "Latin" | "Devanagari" | "Tamil" | "Telugu" | "Bengali" | "Oriya" | "Kannada" | "Gujarati";

export type Language = {
  code: LangCode; name: string; native: string; script: Script;
  /** ISO 639-1 code for the voice engine; null = let it detect (Hinglish) */
  tts: string | null;
  fonts: { sans: string; serif: string };
  /** sentence end used when the copy is split for voice and captions */
  full: string;
  register: string;
  /** a few everyday words, used to tell Hinglish from plain English */
  markers?: string[];
};

const L = (o: Language) => o;
export const LANGUAGES: Record<LangCode, Language> = {
  en: L({ code: "en", name: "English", native: "English", script: "Latin", tts: "en", fonts: { sans: "Inter", serif: "Cormorant Garamond" }, full: ".", register: "Indian English: warm, clear, no Americanisms (say 'saree', 'festive season', '₹')." }),
  "hi-Latn": L({ code: "hi-Latn", name: "Hinglish", native: "Hinglish", script: "Latin", tts: null, fonts: { sans: "Inter", serif: "Cormorant Garamond" }, full: ".",
    register: "Hinglish as people text it: Hindi grammar and everyday Hindi words written in English letters, with English nouns where people really use them ('Diwali ka look ready hai?'). Never Devanagari. Never plain English.",
    markers: ["hai", "hain", "ka", "ki", "ke", "ko", "se", "mein", "aur", "bhi", "yeh", "ye", "woh", "kya", "apna", "apne", "apni", "hum", "aap", "tum", "nahi", "na", "ho", "karo", "kar", "liye", "wala", "wali", "abhi", "bas", "sabse", "jaise", "dekho", "pe", "par", "toh", "ab", "chahiye", "lo", "le", "dil", "pyaar", "khaas", "naya", "nayi"] }),
  hi: L({ code: "hi", name: "Hindi", native: "हिन्दी", script: "Devanagari", tts: "hi", fonts: { sans: "Noto Sans Devanagari", serif: "Noto Serif Devanagari" }, full: "।",
    register: "Everyday, warm Hindi (bolchaal), 'aap' form. Avoid heavy Sanskritised words and literal English calques; English loanwords are fine where Hindi speakers use them." }),
  mr: L({ code: "mr", name: "Marathi", native: "मराठी", script: "Devanagari", tts: "mr", fonts: { sans: "Noto Sans Devanagari", serif: "Noto Serif Devanagari" }, full: ".",
    register: "Standard modern Marathi as spoken in Pune and Mumbai, respectful 'tumhi' form, natural idiom (never Hindi words in Marathi spelling)." }),
  ta: L({ code: "ta", name: "Tamil", native: "தமிழ்", script: "Tamil", tts: "ta", fonts: { sans: "Noto Sans Tamil", serif: "Noto Serif Tamil" }, full: ".",
    register: "Contemporary written Tamil, warm and respectful ('neengal' form), not archaic literary Tamil; avoid needless English." }),
  te: L({ code: "te", name: "Telugu", native: "తెలుగు", script: "Telugu", tts: "te", fonts: { sans: "Noto Sans Telugu", serif: "Noto Serif Telugu" }, full: ".",
    register: "Modern standard Telugu, warm and respectful ('meeru' form), natural for Hyderabad and Vijayawada readers." }),
  bn: L({ code: "bn", name: "Bengali", native: "বাংলা", script: "Bengali", tts: "bn", fonts: { sans: "Noto Sans Bengali", serif: "Noto Serif Bengali" }, full: "।",
    register: "Standard colloquial Bengali (cholito bhasha), respectful 'apni' form; Kolkata idiom; never sadhu bhasha." }),
  or: L({ code: "or", name: "Odia", native: "ଓଡ଼ିଆ", script: "Oriya", tts: "or", fonts: { sans: "Noto Sans Oriya", serif: "Noto Serif Oriya" }, full: "।",
    register: "Standard modern Odia, respectful 'apana' form; craft words such as ବାନ୍ଧ (bandha) and ସମ୍ବଲପୁରୀ (Sambalpuri) in their Odia forms." }),
  kn: L({ code: "kn", name: "Kannada", native: "ಕನ್ನಡ", script: "Kannada", tts: "kn", fonts: { sans: "Noto Sans Kannada", serif: "Noto Serif Kannada" }, full: ".",
    register: "Modern standard Kannada as written in Bengaluru and Mysuru, respectful 'neevu' form." }),
  gu: L({ code: "gu", name: "Gujarati", native: "ગુજરાતી", script: "Gujarati", tts: "gu", fonts: { sans: "Noto Sans Gujarati", serif: "Noto Serif Gujarati" }, full: ".",
    register: "Everyday modern Gujarati, warm and respectful ('tame/aap' form), natural for Ahmedabad and Surat readers." }),
};
export const INDIAN: LangCode[] = ["hi-Latn", "hi", "mr", "ta", "te", "bn", "or", "kn", "gu"];
export const isLang = (c: any): c is LangCode => typeof c === "string" && c in LANGUAGES;

/* ---------- script detection ---------- */

const RANGES: Record<Exclude<Script, "Latin">, [number, number]> = {
  Devanagari: [0x0900, 0x097f], Bengali: [0x0980, 0x09ff], Gujarati: [0x0a80, 0x0aff], Oriya: [0x0b00, 0x0b7f],
  Tamil: [0x0b80, 0x0bff], Telugu: [0x0c00, 0x0c7f], Kannada: [0x0c80, 0x0cff],
};
export function scriptOf(ch: string): Script | "other" | null {
  const cp = ch.codePointAt(0)!;
  if (/\p{P}|\p{S}|\p{N}|\s/u.test(ch)) return null; // the danda (।) is punctuation shared by Hindi, Bengali and Odia
  if (/\p{L}/u.test(ch) && cp < 0x0250) return "Latin";
  for (const [s, [a, b]] of Object.entries(RANGES)) if (cp >= a && cp <= b) return s as Script;
  if (/\p{L}|\p{M}/u.test(ch)) return "other";
  return null; // digits, punctuation, spaces, emoji, ₹
}

/** Letters by script, ignoring hashtags, @handles, links and the brand's own terms (they stay as the brand writes them). */
export function scriptMix(text: string, keep: string[] = []) {
  let t = " " + text + " ";
  for (const k of [...keep].sort((a, b) => b.length - a.length)) if (k.trim()) t = t.split(k).join(" ");
  t = t.replace(/https?:\/\/\S+/g, " ").replace(/[#@][\p{L}\p{M}\p{N}_]+/gu, " ");
  const counts: Partial<Record<Script | "other", number>> = {}; let total = 0;
  for (const ch of t) { const s = scriptOf(ch); if (!s) continue; counts[s] = (counts[s] || 0) + 1; total++; }
  return { counts, total };
}

/** Visible characters (grapheme clusters): "क्षि" is one, as readers see it. */
export function graphemes(text: string) {
  const seg = new Intl.Segmenter("und", { granularity: "grapheme" });
  let n = 0; for (const _ of seg.segment(text)) n++; return n;
}

/* ---------- quality checks ---------- */

export type CopyPiece = { headline?: string; caption?: string; cta?: string; hashtags?: string[] };
export type Problem = { field: string; issue: string };

export const LIMITS = { headline: 70, cta: 28, caption: 2200, hashtags: 30 } as const; // caption and hashtag caps are Instagram's

export function checkCopy(lang: LangCode, piece: CopyPiece, keep: string[] = []): Problem[] {
  const L = LANGUAGES[lang], out: Problem[] = [];
  for (const f of ["headline", "caption", "cta"] as const) {
    const v = piece[f];
    if (v == null || !String(v).trim()) { if (f !== "cta") out.push({ field: f, issue: "missing" }); continue; }
    if (graphemes(v) > LIMITS[f]) out.push({ field: f, issue: `too long (${graphemes(v)} > ${LIMITS[f]})` });
    if (/[\u0000-\u0008�]/.test(v)) out.push({ field: f, issue: "broken characters" });
    const { counts, total } = scriptMix(v, keep);
    if (total < 2) continue;
    const share = (counts[L.script] || 0) / total;
    if (L.script === "Latin") {
      const native = Object.entries(counts).filter(([s]) => s !== "Latin").reduce((a, [, n]) => a + (n || 0), 0);
      if (native / total > 0.02) out.push({ field: f, issue: `uses non-Latin script; ${L.name} must be in English letters` });
    } else if (share < 0.85) out.push({ field: f, issue: `only ${Math.round(share * 100)}% in ${L.script} script` });
    else {
      const wrong = Object.entries(counts).filter(([s, n]) => s !== L.script && s !== "Latin" && (n || 0) > 0).map(([s]) => s);
      if (wrong.length) out.push({ field: f, issue: `mixes in ${wrong.join(", ")} script` });
    }
  }
  if (lang === "hi-Latn") {
    const words = [piece.headline, piece.caption].join(" ").toLowerCase().match(/[a-z]+/g) || [];
    const hits = words.filter((w) => L.markers!.includes(w)).length;
    if (words.length >= 6 && hits / words.length < 0.08) out.push({ field: "caption", issue: "reads as plain English, not Hinglish" });
  }
  const tags = piece.hashtags || [];
  if (tags.length > LIMITS.hashtags) out.push({ field: "hashtags", issue: `more than ${LIMITS.hashtags} hashtags` });
  if (tags.some((t) => !/^#[\p{L}\p{M}\p{N}_]{2,60}$/u.test(t))) out.push({ field: "hashtags", issue: "a hashtag has spaces or symbols" });
  return out;
}

/** Brand and product names the source used must survive verbatim (not translated, not transliterated). */
export function keptTerms(source: CopyPiece, out: CopyPiece, keep: string[]): Problem[] {
  const src = [source.headline, source.caption, source.cta, ...(source.hashtags || [])].join(" ");
  const dst = [out.headline, out.caption, out.cta, ...(out.hashtags || [])].join(" ");
  return keep.filter((k) => k.trim() && src.includes(k) && !dst.includes(k)).map((k) => ({ field: "caption", issue: `"${k}" must stay exactly as written` }));
}

/* ---------- prompting ---------- */

export type TranscreateInput = { source: CopyPiece; from: LangCode; to: LangCode[]; brand: string; keep: string[]; tone?: string; occasion?: string; product?: string };

export function transcreatePrompt(i: TranscreateInput, notes: Partial<Record<LangCode, Problem[]>> = {}): string {
  const langs = i.to.map((c) => {
    const L = LANGUAGES[c], fix = notes[c]?.length ? `\n   FIX FROM LAST ATTEMPT: ${notes[c]!.map((p) => `${p.field}: ${p.issue}`).join("; ")}` : "";
    return `- "${c}" = ${L.name} (${L.native}), ${L.script === "Latin" ? "English letters" : L.script + " script"}. ${L.register}${fix}`;
  }).join("\n");
  return `You are Kathavi's senior multilingual copywriter for Indian brands. TRANSCREATE (do not translate word for word) this social post for ${i.brand} into each language below, so a native reader feels it was written for them.

SOURCE (${LANGUAGES[i.from].name}):
${JSON.stringify(i.source, null, 1)}
${i.product ? `PRODUCT: ${i.product}\n` : ""}${i.occasion ? `OCCASION: ${i.occasion} (use the greeting and imagery people in each language really use for it)\n` : ""}${i.tone ? `BRAND TONE: ${i.tone}\n` : ""}
LANGUAGES:
${langs}

RULES
1. Keep these exactly as written, in English letters, never translated or transliterated: ${i.keep.filter(Boolean).map((k) => `"${k}"`).join(", ") || "(none)"}.
2. Prices in ₹ with Indian digit grouping (₹18,500) and Western digits. Keep any discount, date or claim exactly; never add a claim the source does not make.
3. Headline at most ${LIMITS.headline} visible characters; CTA at most ${LIMITS.cta}; caption as long as the source, or shorter.
4. Hashtags: keep the brand's own hashtags unchanged; add at most 3 that people writing in that language really use (in its script where that is how people tag). No spaces in a hashtag.
5. No emoji the source did not use, except one fitting festival emoji when there is an OCCASION.

Answer with JSON only: {"<language code>": {"headline": "...", "caption": "...", "cta": "...", "hashtags": ["#..."]}, ...} with exactly these keys: ${i.to.map((c) => `"${c}"`).join(", ")}.`;
}

/** Splits text at sentence ends of the language, for voice chunks and caption lines. */
export function sentences(lang: LangCode, text: string) {
  const end = LANGUAGES[lang].full === "।" ? /(?<=[।॥!?.])\s+/ : /(?<=[.!?])\s+/;
  return text.split(end).map((s) => s.trim()).filter(Boolean);
}

/** CSS font stacks that render every Indian script, matching a template's serif or sans feel. */
export function fontStack(lang: LangCode, feel: "serif" | "sans", base?: string) {
  const L = LANGUAGES[lang], f = feel === "serif" ? L.fonts.serif : L.fonts.sans;
  return [base, f, L.fonts.sans, feel === "serif" ? "serif" : "sans-serif"].filter(Boolean).map((x) => (/^(serif|sans-serif)$/.test(x!) ? x : `"${x}"`)).join(", ");
}

/** Voice settings: Eleven v3 speaks all nine languages (Multilingual v2 lacks Marathi, Bengali, Odia, Telugu, Kannada, Gujarati). */
export function voiceFor(lang: LangCode, override?: string) {
  const L = LANGUAGES[lang];
  return { model: override || (lang === "en" ? process.env.ELEVENLABS_MODEL_ID || "eleven_multilingual_v2" : "eleven_v3"), languageCode: L.tts };
}

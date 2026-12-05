import { LANGUAGES, checkCopy, keptTerms, transcreatePrompt, type CopyPiece, type LangCode, type Problem, type TranscreateInput } from "./lang";

export type Writer = (prompt: string, timeoutMs: number) => Promise<string>;
export type LangResult = { language: LangCode; copy: CopyPiece | null; problems: Problem[]; attempts: number };

/** Parses one language's JSON from the model. Anything off is treated as a problem to fix, never shown as copy. */
export function parseOne(text: string, lang: LangCode): CopyPiece | null {
  try {
    const a = text.indexOf("{"), b = text.lastIndexOf("}");
    const j = JSON.parse(text.slice(a, b + 1)); const o = j[lang] ?? j;
    if (!o || typeof o !== "object") return null;
    const str = (v: any) => (typeof v === "string" ? v.normalize("NFC").trim() : undefined);
    return { headline: str(o.headline), caption: str(o.caption), cta: str(o.cta), hashtags: Array.isArray(o.hashtags) ? o.hashtags.filter((h: any) => typeof h === "string").map((h: string) => h.trim()) : [] };
  } catch { return null; }
}

/** One writer call per language, all at once; each language that fails its checks gets one corrected retry, but only
 *  while there is time left: the whole request must finish inside the host's ~30 s limit (budgetMs). */
export async function transcreate(input: TranscreateInput, write: Writer, maxAttempts = 2, budgetMs = 27_000, now = () => Date.now()): Promise<LangResult[]> {
  const end = now() + budgetMs;
  return Promise.all(input.to.map(async (lang): Promise<LangResult> => {
    let notes: Problem[] = [], copy: CopyPiece | null = null, attempts = 0;
    while (attempts < maxAttempts) {
      const left = end - now();
      if (left < 8_000) { if (!attempts) notes = [{ field: "service", issue: "no time left to write this language" }]; break; } // a retry needs at least 8 s
      attempts++;
      let text = "";
      try { text = await write(transcreatePrompt({ ...input, to: [lang] }, notes.length ? { [lang]: notes } : {}), Math.min(20_000, left - 1_000)); }
      catch (e) { notes = [{ field: "service", issue: (e as Error).message.slice(0, 120) }]; continue; }
      copy = parseOne(text, lang);
      notes = copy ? [...checkCopy(lang, copy, input.keep), ...keptTerms(input.source, copy, input.keep)] : [{ field: "format", issue: "answer was not the JSON asked for" }];
      if (!notes.length) return { language: lang, copy, problems: [], attempts };
    }
    return { language: lang, copy: notes.some((n) => n.field === "format" || n.field === "service") ? null : copy, problems: notes, attempts };
  }));
}

export const languageName = (c: LangCode) => LANGUAGES[c].name;

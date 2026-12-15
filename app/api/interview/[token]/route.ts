import { route, json, HttpError } from "@/lib/ctx";
import { supabaseAnon } from "@/lib/supabase/server";
import { isLang, type LangCode } from "@/lib/lang";
import { tryOpen, sealFor } from "@/lib/venture/seal";
import { validToken, checkAudio, SARVAM_CODE, MAX_TEXT_ANSWER, RESPONDENT_UI } from "@/lib/venture/interviews";
import { transcribe } from "@/lib/models/providers";
export const dynamic = "force-dynamic"; export const maxDuration = 30;
type P = { params: Promise<{ token: string }> };

/* The respondent's side of an interview. No sign-in: the unguessable link is the key, every write goes through a
   function guarded by the server secret, and audio is transcribed then dropped. */
const secret = () => process.env.VX_SERVER_SECRET || "";

async function open(token: string) {
  if (!validToken(token)) throw new HttpError(404, "This link is not valid.");
  const r = await supabaseAnon().rpc("vx_interview_open", { p_token: token, p_secret: secret() });
  if (r.error) throw new HttpError(500, "Could not open the interview.");
  if (!r.data) throw new HttpError(410, "This interview link has expired or was closed.", "closed");
  return r.data as { id: string; venture_id: string; venture: string; language: LangCode; guide: string; status: string; consented: boolean; answered: number[] };
}

export const GET = route(async (_req: Request, { params }: P) => {
  const { token } = await params;
  const iv = await open(token);
  const g = tryOpen<any>(iv.venture_id, iv.guide);
  if (!g) throw new HttpError(500, "Could not read this interview.");
  const lang: LangCode = isLang(iv.language) ? iv.language : "en";
  // the founder-only notes ("why" each question is asked) never reach the respondent
  return json({ venture: iv.venture, language: lang, ui: RESPONDENT_UI[lang], consented: iv.consented, answered: iv.answered, done: iv.status !== "answering" && iv.status !== "invited",
    intro: g.intro, closing: g.closing, questions: (g.questions || []).map((q: any) => q.q) });
});

export const POST = route(async (req: Request, { params }: P) => {
  const { token } = await params;
  const iv = await open(token);
  const sb = supabaseAnon();
  const type = req.headers.get("content-type") || "";
  if (type.startsWith("application/json")) {
    const b = await req.json().catch(() => ({}));
    if (b.action === "consent") { await sb.rpc("vx_interview_consent", { p_token: token, p_secret: secret() }); return json({ ok: true }); }
    if (b.action === "finish") { await sb.rpc("vx_interview_finish", { p_token: token, p_secret: secret() }); return json({ ok: true }); }
    if (b.action === "text") {
      const text = String(b.text || "").trim();
      if (text.length < 2 || text.length > MAX_TEXT_ANSWER) throw new HttpError(400, "Write between a few words and 1,500 characters.");
      return json(await save(token, iv, Number(b.question), "text", text, null, 0));
    }
    throw new HttpError(400, "Unknown action.");
  }
  // a voice answer: multipart with "audio", "question" and "seconds"
  const form = await req.formData().catch(() => null);
  const audio = form?.get("audio");
  if (!form || !(audio instanceof Blob)) throw new HttpError(400, "No recording received.");
  const seconds = Number(form.get("seconds"));
  const bad = checkAudio(audio.type, audio.size, seconds); if (bad) throw new HttpError(400, bad);
  if (!iv.consented) throw new HttpError(409, "Please agree first.");
  const lang: LangCode = isLang(iv.language) ? iv.language : "en";
  let t;
  try { t = await transcribe(audio, lang === "en" ? null : SARVAM_CODE[lang], 22000); }
  catch (e: any) { throw new HttpError(502, e.message || "Could not understand the recording. Try again, or type your answer."); }
  if (!t.transcript.trim()) throw new HttpError(422, "We could not hear any words. Try again closer to the phone, or type your answer.");
  return json({ ...(await save(token, iv, Number(form.get("question")), "voice", t.transcript.trim().slice(0, 4000), t.language, Math.min(30, seconds))), transcript: t.transcript.trim() });
});

async function save(token: string, iv: { venture_id: string; consented: boolean }, question: number, kind: "voice" | "text", text: string, lang: string | null, seconds: number) {
  if (!Number.isInteger(question) || question < 0 || question > 40) throw new HttpError(400, "Unknown question.");
  const r = await supabaseAnon().rpc("vx_interview_answer", { p_token: token, p_secret: secret(), p_question: question, p_kind: kind, p_transcript: sealFor(iv.venture_id, text), p_language: lang ? lang.slice(0, 12) : null, p_seconds: seconds });
  if (r.error) {
    if (/no_consent/.test(r.error.message)) throw new HttpError(409, "Please agree first.");
    if (/closed/.test(r.error.message)) throw new HttpError(410, "This interview has closed.");
    if (/too_many/.test(r.error.message)) throw new HttpError(429, "This interview already has all the answers it can take. Thank you!");
    throw new HttpError(500, "Could not save the answer. Try again.");
  }
  return { ok: true, id: r.data };
}

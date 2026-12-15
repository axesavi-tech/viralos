import { ctx, route, json, requireWrite, HttpError } from "@/lib/ctx";
import { isLang, type LangCode } from "@/lib/lang";
import { getVenture, loadState, planFor } from "@/lib/venture/store";
import { sealFor } from "@/lib/venture/seal";
import { newToken, inviteLink, inviteText } from "@/lib/venture/interviews";
import { logEvent } from "@/lib/fidelity/server";
export const dynamic = "force-dynamic";
type P = { params: Promise<{ id: string }> };

/* Empathise: one private link per respondent, made from the approved guide in their language, shared on WhatsApp. */
export const POST = route(async (req: Request, { params }: P) => {
  const c = await ctx(req); requireWrite(c); const { id } = await params;
  const v = await getVenture(c, id);
  const ent = await planFor(c, v);
  const b = await req.json().catch(() => ({}));
  const language: LangCode = isLang(b.language) ? b.language : v.language;
  const state = await loadState(c, id);
  if (state.interviews.length >= ent.interviewsPerVenture) throw new HttpError(402, `${ent.label} includes ${ent.interviewsPerVenture} interviews per idea. An Idea Pass includes 20.`, "upgrade");
  const guide = state.artifacts.filter((a) => a.kind === "interview_guide" && a.status === "locked" && (a.value?.language || v.language) === language).sort((a, b) => b.version - a.version)[0];
  if (!guide) throw new HttpError(409, `Approve an interview guide in this language first.`, "no_guide");
  const label = String(b.label || "").trim().replace(/[^\p{L}\p{N} .'-]+/gu, "").slice(0, 60) || `Respondent ${state.interviews.length + 1}`;
  if (state.interviews.some((i) => i.label === label)) throw new HttpError(400, "Use a different label for each respondent.");
  const token = newToken();
  const { data, error } = await c.sb.from("vx_interviews").insert({ workspace_id: c.ws, venture_id: id, token, language, guide: sealFor(id, guide.value), label, created_by: c.user.id }).select("id,expires_at").single();
  if (error) throw new HttpError(400, error.message);
  const origin = process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin;
  const link = `${origin}/i/${token}`;
  await logEvent(c, "interview_sent", { language });
  return json({ id: data.id, label, link, expires_at: data.expires_at, text: inviteText(language, v.name, link), whatsapp: inviteLink(language, v.name, link, typeof b.phone === "string" && b.phone.trim() ? b.phone : undefined) }, 201);
});

/* The link again (to resend), for one interview. */
export const GET = route(async (req: Request, { params }: P) => {
  const c = await ctx(req); const { id } = await params;
  const v = await getVenture(c, id);
  const iid = new URL(req.url).searchParams.get("interview") || "";
  const { data } = await c.sb.from("vx_interviews").select("id,token,language,label,status,expires_at").eq("venture_id", id).eq("id", iid).maybeSingle();
  if (!data) throw new HttpError(404, "Unknown interview.");
  const origin = process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin;
  const link = `${origin}/i/${data.token}`;
  return json({ ...data, token: undefined, link, whatsapp: inviteLink(data.language, v.name, link) });
});

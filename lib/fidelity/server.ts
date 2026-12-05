import "server-only";
import type { Ctx } from "../ctx";
import { HttpError } from "../ctx";
import { getFile } from "../storage";
import { safeFetch } from "../safefetch";
import { complete, toMessages, parseJSON } from "../anthropic";
import { settings } from "../credits";
import { checkFidelity, parseJudge, JUDGE_PROMPT, type Report, type JudgeResult } from "./index";
import sharp from "sharp";

const MAX_BYTES = 15 * 1024 * 1024;

/** Storage path inside the workspace for an app URL (/api/assets/file?p=...), or "" for an outside URL. */
export function assetPath(url: string) {
  const m = String(url || "").match(/[?&]p=([^&]+)/);
  return m ? decodeURIComponent(m[1]) : "";
}

/** Image bytes from our storage or from a public https address (store CDNs), never from an internal address. */
export async function loadImage(c: Ctx, url: string): Promise<Buffer> {
  const p = assetPath(url);
  if (p) {
    if (!p.startsWith(c.ws + "/")) throw new HttpError(403, "That image belongs to another workspace.", "forbidden");
    const blob = await getFile(c, p);
    if (blob.size > MAX_BYTES) throw new HttpError(413, "That image is too large to check.");
    return Buffer.from(await blob.arrayBuffer());
  }
  if (!/^https:\/\//i.test(url)) throw new HttpError(400, "Use an uploaded image or an https link.");
  const r = await safeFetch(url, MAX_BYTES, { accept: "image/*" });
  if (r.truncated) throw new HttpError(413, "That image is too large to check.");
  if (!/^image\//.test(r.headers.get("content-type") || "")) throw new HttpError(415, "That link is not an image.");
  return r.bytes;
}

/** Claude looks at both images and returns where the product is and what changed. Small JPEGs keep it fast and cheap. */
export function visionJudge(c: Ctx, timeoutMs = 20000) {
  return async (original: Buffer, generated: Buffer): Promise<JudgeResult | null> => {
    if (!process.env.ANTHROPIC_API_KEY) return null;
    const s = await settings(c);
    const model = s.providers.vision_model || s.providers.text_model || "claude-sonnet-5-5";
    const small = (b: Buffer) => sharp(b).rotate().resize(1024, 1024, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
    const [o, g] = await Promise.all([small(original), small(generated)]);
    const r = await complete(model, toMessages(JUDGE_PROMPT, [{ media_type: "image/jpeg", data: o.toString("base64") }, { media_type: "image/jpeg", data: g.toString("base64") }]), { maxTokens: 700, timeoutMs });
    try { return parseJudge(parseJSON(r.text)); } catch { return null; }
  };
}

export async function recordReport(c: Ctx, assetUrl: string, originalRef: string, report: Report, lockedFrom: string | null = null) {
  const r = await c.sb.from("vx_fidelity").insert({ workspace_id: c.ws, asset_path: assetPath(assetUrl) || assetUrl.slice(0, 400), original_ref: originalRef.slice(0, 1000), score: report.score, verdict: report.verdict, report, locked_from: lockedFrom, created_by: c.user.id }).select("id").single();
  if (r.error) throw new Error(r.error.message);
  return r.data.id as string;
}

export async function latestReport(c: Ctx, assetUrl: string) {
  const path = assetPath(assetUrl) || assetUrl;
  const { data } = await c.sb.from("vx_fidelity").select("id,score,verdict,report,created_at").eq("workspace_id", c.ws).eq("asset_path", path).order("created_at", { ascending: false }).limit(1).maybeSingle();
  return data as { id: string; score: number; verdict: "pass" | "review" | "reject"; report: Report; created_at: string } | null;
}

/** Runs and records the check. Never throws for the caller's main flow when `soft` is set: the image still arrives. */
export async function checkAndRecord(c: Ctx, originalUrl: string, generatedUrl: string, opts: { soft?: boolean } = {}) {
  try {
    const [o, g] = await Promise.all([loadImage(c, originalUrl), loadImage(c, generatedUrl)]);
    const report = await checkFidelity(o, g, { judge: visionJudge(c) });
    const id = await recordReport(c, generatedUrl, originalUrl, report);
    await logEvent(c, "fidelity_checked", { verdict: report.verdict, score: report.score, judged: report.judged });
    return { id, ...report };
  } catch (e) {
    if (!opts.soft) throw e;
    console.error("[fidelity]", (e as Error).message);
    return null;
  }
}

export async function logEvent(c: Ctx, name: string, props: Record<string, unknown> = {}) {
  await c.sb.from("vx_events").insert({ workspace_id: c.ws, user_id: c.user.id, name, props }).then(() => undefined, () => undefined);
}

/** Publishing gate: an image whose latest product check failed goes out only with an owner/admin override recorded
 *  against that very report. Images with no report (no product photo) and passing or flagged images go through. */
export async function assertPublishable(c: Pick<Ctx, "sb" | "ws">, urls: string[]) {
  for (const u of urls) {
    const path = assetPath(u); if (!path) continue;
    const { data: rep } = await c.sb.from("vx_fidelity").select("id,verdict").eq("workspace_id", c.ws).eq("asset_path", path).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (rep?.verdict !== "reject") continue;
    const { data: ok } = await c.sb.from("vx_approvals").select("id").eq("workspace_id", c.ws).eq("asset_path", path).eq("fidelity_id", rep.id).not("override_reason", "is", null).limit(1).maybeSingle();
    if (!ok) throw new HttpError(409, "One of these images failed the product check. Lock the product or have an owner approve it with a reason before publishing.", "fidelity_blocked");
  }
}

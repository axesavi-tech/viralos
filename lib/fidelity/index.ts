import "server-only";
import sharp from "sharp";
import { measure, combine, hex, THRESHOLDS, type Raster, type Judge, type Verdict, type Components } from "./metrics";

/* Product-True check: measures how faithfully an AI image keeps the seller's product, explains what drifted, and blocks
   approval below the threshold. When an image fails, "pattern lock" puts the real product photo (cut out) back into the
   AI scene, so the customer always has a product-true version to approve. */

export const FIDELITY_VERSION = "pt-1.0";
const SIZE = 384; // measurement resolution: enough for weave and motif structure, fast on a small server

export type Box = { x: number; y: number; w: number; h: number };
export type JudgeResult = Judge & { box: Box | null };
export type Report = {
  version: string; score: number; verdict: Verdict; reasons: string[]; components: Components; meanDeltaE: number;
  judged: boolean; box: Box | null; thresholds: typeof THRESHOLDS;
  palettes: { original: string[]; generated: string[] }; worstColour: { original: string; deltaE: number } | null;
};

export async function decode(buf: Buffer | Uint8Array, max = SIZE): Promise<Raster> {
  const { data, info } = await sharp(buf).rotate().resize(max, max, { fit: "inside", withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8Array(data.buffer, data.byteOffset, data.length) };
}

/** Validates the vision judge's JSON; anything malformed means "no judge", never a crash or a made-up score. */
export function parseJudge(raw: unknown): JudgeResult | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as any, n = (v: any) => (Number.isFinite(+v) ? Math.max(0, Math.min(100, Math.round(+v))) : null);
  const s = { colour: n(o.colour ?? o.color), pattern: n(o.pattern), shape: n(o.shape), details: n(o.details) };
  if (Object.values(s).some((v) => v === null) || typeof o.same_product !== "boolean") return null;
  let box: Box | null = null;
  if (Array.isArray(o.box) && o.box.length === 4 && o.box.every((v: any) => Number.isFinite(+v))) {
    const [x, y, w, h] = o.box.map((v: any) => Math.max(0, Math.min(1, +v)));
    if (w > 0.03 && h > 0.03 && x + w <= 1.001 && y + h <= 1.001) box = { x, y, w, h };
  }
  const issues = Array.isArray(o.issues) ? o.issues.filter((i: any) => typeof i === "string" && i.trim()).map((i: string) => i.trim().slice(0, 160)).slice(0, 5) : [];
  return { sameProduct: o.same_product, colour: s.colour!, pattern: s.pattern!, shape: s.shape!, details: s.details!, issues, box };
}

export const JUDGE_PROMPT = `You are a product-photography quality inspector for an Indian handloom, fashion and jewellery marketplace.
Image 1 is the seller's real product photo. Image 2 is an AI-made marketing image that must show the SAME physical product.
Buyers return products that do not match the photos, so be strict: a motif, border, weave, stone, metal tone or colour that changed is a failure.
Answer with JSON only:
{"same_product": true|false,
 "box": [x, y, w, h],            // where the product sits in image 2, as fractions 0-1 of its width and height
 "colour": 0-100, "pattern": 0-100, "shape": 0-100, "details": 0-100,
 "issues": ["short, specific, buyer-facing sentences about anything that differs; empty if none"]}
Scores: 100 = indistinguishable, 85 = only lighting differs, 70 = small visible change, below 60 = a buyer would notice.`;

export type Deps = { judge?: (original: Buffer, generated: Buffer) => Promise<JudgeResult | null> };

/** Measures one generated image against the original product photo. */
export async function checkFidelity(original: Buffer, generated: Buffer, deps: Deps = {}): Promise<Report> {
  let judge: JudgeResult | null = null;
  if (deps.judge) { try { judge = await deps.judge(original, generated); } catch { judge = null; } }
  const [o, g] = await Promise.all([decode(original), decode(generated, Math.round(SIZE * 1.6))]);
  const m = measure(o, g, judge?.box ? pad(judge.box, 0.04) : undefined);
  const c = combine(m.components, judge, m.meanDeltaE, m.worst?.deltaE || 0);
  return {
    version: FIDELITY_VERSION, score: c.score, verdict: c.verdict, reasons: c.reasons, components: m.components, meanDeltaE: +m.meanDeltaE.toFixed(2),
    judged: !!judge, box: judge?.box || null, thresholds: THRESHOLDS,
    palettes: { original: m.originalPalette.map((s) => hex(s.rgb)), generated: m.generatedPalette.map((s) => hex(s.rgb)) },
    worstColour: m.worst ? { original: hex(m.worst.from.rgb), deltaE: +m.worst.deltaE.toFixed(1) } : null,
  };
}

const pad = (b: Box, p: number): Box => {
  const x = Math.max(0, b.x - p), y = Math.max(0, b.y - p);
  return { x, y, w: Math.min(1 - x, b.w + 2 * p), h: Math.min(1 - y, b.h + 2 * p) };
};

/** Pattern lock: the real product (a transparent cut-out) placed into the AI scene where the AI drew it, with a soft
 *  contact shadow. Pixels of the product are the seller's own, so the result passes by construction. */
export async function lockComposite(cutoutPng: Buffer, scene: Buffer, box: Box | null): Promise<Buffer> {
  const bg = sharp(scene).rotate();
  const meta = await bg.metadata();
  const W = meta.width || 1080, H = meta.height || 1350;
  const target = box || { x: 0.15, y: 0.12, w: 0.7, h: 0.76 }; // no box: centre the product, as a studio shot would
  const bw = Math.max(16, Math.round(target.w * W)), bh = Math.max(16, Math.round(target.h * H));
  const product = await sharp(cutoutPng).ensureAlpha().trim({ threshold: 1 }).resize(bw, bh, { fit: "inside" }).png().toBuffer({ resolveWithObject: true });
  const pw = product.info.width, ph = product.info.height;
  const left = Math.round(target.x * W + (bw - pw) / 2), top = Math.round(target.y * H + (bh - ph) / 2);
  // contact shadow: the product's own silhouette, 28% black, softened
  const softAlpha = await sharp(product.data).extractChannel("alpha").linear(0.28, 0).raw().toBuffer();
  const shadow = await sharp({ create: { width: pw, height: ph, channels: 3, background: { r: 0, g: 0, b: 0 } } })
    .joinChannel(softAlpha, { raw: { width: pw, height: ph, channels: 1 } })
    .blur(Math.max(2, Math.round(Math.min(pw, ph) * 0.03))).png().toBuffer().catch(() => null);
  const layers: sharp.OverlayOptions[] = [];
  if (shadow) layers.push({ input: shadow, left: clamp(left + Math.round(pw * 0.015), W - pw), top: clamp(top + Math.round(ph * 0.025), H - ph) });
  layers.push({ input: product.data, left: clamp(left, W - pw), top: clamp(top, H - ph) });
  return bg.composite(layers).png().toBuffer();
}
const clamp = (v: number, max: number) => Math.max(0, Math.min(Math.max(0, max), v));

/** The approval rule. A rejected image cannot be approved unless an owner/admin overrides it with a stated reason. */
export function approvalGate(report: Pick<Report, "verdict" | "score"> | null, o: { role: string; override?: string }) {
  if (!report) return { ok: true, flagged: false, note: "No product photo: nothing to compare." };
  if (report.verdict === "pass") return { ok: true, flagged: false, note: "" };
  if (report.verdict === "review") return { ok: true, flagged: true, note: "Approved with a fidelity flag. Compare side by side before it goes out." };
  const reason = String(o.override || "").trim();
  if (["owner", "admin"].includes(o.role) && reason.length >= 8) return { ok: true, flagged: true, note: `Approved over a failed fidelity check: ${reason.slice(0, 200)}` };
  return { ok: false, flagged: true, note: "This image fails the product check. Use the pattern-locked version, regenerate, or ask an owner to override with a reason." };
}

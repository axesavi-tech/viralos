import { ctx, route, json, requireWrite, HttpError } from "@/lib/ctx";
import { charge, refund, settings } from "@/lib/credits";
import { falRun, firstUrl } from "@/lib/fal";
import { putFile, toPublicUrl } from "@/lib/storage";
import { safeFetch } from "@/lib/safefetch";
import { checkFidelity, lockComposite, type Box } from "@/lib/fidelity";
import { loadImage, visionJudge, recordReport, latestReport, logEvent } from "@/lib/fidelity/server";
export const maxDuration = 120;

/* Pattern lock. 1) cut the real product out of the seller's photo, 2) ask the image model to clear the AI-drawn product
   from the scene, 3) place the real product where the AI put it. The product's pixels are the seller's own. */
export const POST = route(async (req: Request) => {
  const c = await ctx(req); requireWrite(c);
  const b = await req.json();
  if (!b.original || !b.generated) throw new HttpError(400, "Send the product photo (original) and the AI image (generated).");
  const s = await settings(c);
  const prior = await latestReport(c, b.generated);
  const box: Box | null = validBox(b.box) || prior?.report?.box || null;
  const t0 = Date.now(), left = () => 27_000 - (Date.now() - t0); // stay inside the host's ~30 s request limit
  const ch = await charge(c, "fidelity_lock", 1, {});
  try {
    const [origPub, genPub] = await Promise.all([toPublicUrl(c, b.original, 1800), toPublicUrl(c, b.generated, 1800)]);
    const cut = firstUrl(await falRun(s.providers.cutout_model || "fal-ai/birefnet/v2", { image_url: origPub, model: "General Use (Heavy)", output_format: "png" }));
    if (!cut) throw new Error("Could not cut the product out of your photo.");
    const cutout = (await safeFetch(cut, 25_000_000, { accept: "image/*" })).bytes;
    let scene = await loadImage(c, b.generated);
    if (left() > 16_000) try { // best effort, when time allows: a cleared scene avoids edges of the AI product showing
      const cleared = firstUrl(await falRun(s.providers.image_model_edit || "fal-ai/nano-banana/edit", { prompt: "Remove the product completely. Keep the background, props, light and composition exactly as they are. Fill the space naturally.", image_urls: [genPub], num_images: 1, output_format: "png" }));
      if (cleared) scene = (await safeFetch(cleared, 25_000_000, { accept: "image/*" })).bytes;
    } catch (e) { console.error("[lock clear]", (e as Error).message); }
    const out = await lockComposite(cutout, scene, box);
    const saved = await putFile(c, out, "image/png", "image", "locked.png");
    const report = await checkFidelity(await loadImage(c, b.original), out, { judge: left() > 9_000 ? visionJudge(c, left() - 4_000) : undefined });
    const id = await recordReport(c, saved.url, b.original, report, prior?.id || null);
    await logEvent(c, "fidelity_locked", { before: prior?.verdict || null, after: report.verdict });
    return json({ url: saved.url, report: { id, ...report }, credits: ch.amount, balance: ch.balance });
  } catch (e) { await refund(c, ch.ref); throw e; }
});

function validBox(v: any): Box | null {
  if (!v || typeof v !== "object") return null;
  const n = ["x", "y", "w", "h"].map((k) => Number(v[k]));
  if (n.some((x) => !Number.isFinite(x) || x < 0 || x > 1) || n[2] < 0.03 || n[3] < 0.03) return null;
  return { x: n[0], y: n[1], w: n[2], h: n[3] };
}

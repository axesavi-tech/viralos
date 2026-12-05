import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
const M = await import("../lib/fidelity/metrics.ts");
const F = await import("../lib/fidelity/index.ts");

/* Synthetic products. An "ikat" swatch: crimson and gold diagonal bands with a gold border, on a white studio backdrop. */
type RGB = [number, number, number];
const CRIMSON: RGB = [150, 20, 40], GOLD: RGB = [212, 160, 50], WHITE: RGB = [250, 250, 248], BLUE: RGB = [30, 60, 160], GREEN: RGB = [40, 120, 60];
function swatch(w: number, h: number, o: { a?: RGB; b?: RGB; pattern?: "ikat" | "check" | "solid"; bg?: RGB; inset?: number; light?: number } = {}) {
  const a = o.a || CRIMSON, b = o.b || GOLD, bg = o.bg || WHITE, inset = o.inset ?? 0.15, light = o.light ?? 1;
  const d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4; let c = bg;
    const ix = x / w, iy = y / h;
    if (ix > inset && ix < 1 - inset && iy > inset && iy < 1 - inset) {
      const border = ix < inset + 0.04 || ix > 1 - inset - 0.04 || iy < inset + 0.04 || iy > 1 - inset - 0.04;
      if (border) c = b;
      else if (o.pattern === "solid") c = a;
      else if (o.pattern === "check") c = (Math.floor(x / 10) + Math.floor(y / 10)) % 2 ? a : b;
      else c = Math.floor((x + y) / 9) % 3 === 0 ? b : a; // diagonal ikat bands
    }
    d[i] = Math.min(255, c[0] * light); d[i + 1] = Math.min(255, c[1] * light); d[i + 2] = Math.min(255, c[2] * light); d[i + 3] = 255;
  }
  return { width: w, height: h, data: d };
}
const png = (r: { width: number; height: number; data: Uint8Array }) => sharp(Buffer.from(r.data), { raw: { width: r.width, height: r.height, channels: 4 } }).png().toBuffer();
/** The product cut from `src` and dropped into a plain-coloured "scene", the way an AI lifestyle shot places it. */
async function inScene(src: Buffer, scene: RGB, box: { x: number; y: number; w: number; h: number }, W = 600, H = 750) {
  const prod = await sharp(src).extract({ left: 45, top: 45, width: 210, height: 210 }).resize(Math.round(box.w * W), Math.round(box.h * H), { fit: "fill" }).toBuffer();
  return sharp({ create: { width: W, height: H, channels: 3, background: { r: scene[0], g: scene[1], b: scene[2] } } })
    .composite([{ input: prod, left: Math.round(box.x * W), top: Math.round(box.y * H) }]).png().toBuffer();
}

test("CIEDE2000 matches the published reference pairs (Sharma et al.)", () => {
  assert.ok(Math.abs(M.deltaE2000([50, 2.6772, -79.7751], [50, 0, -82.7485]) - 2.0425) < 1e-3);
  assert.ok(Math.abs(M.deltaE2000([50, -1.3802, -84.2814], [50, 0, -82.7485]) - 1.0) < 1e-3);
  assert.ok(Math.abs(M.deltaE2000([50, 2.5, 0], [56, -27, -3]) - 31.903) < 1e-2);
  assert.equal(M.deltaE2000([60, 10, 10], [60, 10, 10]), 0);
});

test("Lab conversion: white, black and a saturated red", () => {
  const w = M.rgbToLab(255, 255, 255), k = M.rgbToLab(0, 0, 0), r = M.rgbToLab(255, 0, 0);
  assert.ok(Math.abs(w[0] - 100) < 0.01 && Math.abs(w[1]) < 0.01 && Math.abs(w[2]) < 0.01);
  assert.ok(Math.abs(k[0]) < 0.01);
  assert.ok(Math.abs(r[0] - 53.24) < 0.05 && Math.abs(r[1] - 80.09) < 0.05 && Math.abs(r[2] - 67.2) < 0.05);
});

test("product mask drops a white studio backdrop and keeps the product", () => {
  const s = swatch(100, 100), m = M.productMask(s);
  assert.equal(m[0], 0); assert.equal(m[50 * 100 + 50], 1);
  const on = m.reduce((a, v) => a + v, 0);
  assert.ok(on > 0.45 * 10000 && on < 0.55 * 10000, `product share ${on}`);
});

test("palette is deterministic and finds both dyes", () => {
  const s = swatch(120, 120), m = M.productMask(s);
  const p1 = M.palette(s, m), p2 = M.palette(s, m);
  assert.deepEqual(p1.map((x) => M.hex(x.rgb)), p2.map((x) => M.hex(x.rgb)));
  const labs = [M.rgbToLab(...CRIMSON), M.rgbToLab(...GOLD)];
  for (const l of labs) assert.ok(p1.some((x) => M.deltaE2000(x.lab, l) < 3), "dye missing from palette");
});

test("colour score curve", () => {
  assert.equal(M.colourScore(1), 100); assert.equal(M.colourScore(7), 70); assert.equal(M.colourScore(12), 40); assert.equal(M.colourScore(30), 0);
});

test("identical product scores ~100 and passes", async () => {
  const a = await png(swatch(300, 300));
  const r = await F.checkFidelity(a, a);
  assert.equal(r.verdict, "pass"); assert.ok(r.score >= 95, `score ${r.score}`); assert.ok(r.meanDeltaE < 1);
});

test("same product in an AI scene, located by the judge, passes", async () => {
  const a = await png(swatch(300, 300)), box = { x: 0.2, y: 0.25, w: 0.55, h: 0.45 };
  const g = await inScene(a, [70, 60, 55], box);
  const judge = async () => ({ sameProduct: true, colour: 92, pattern: 94, shape: 90, details: 90, issues: [], box });
  const r = await F.checkFidelity(a, g, { judge });
  assert.equal(r.verdict, "pass", JSON.stringify(r)); assert.deepEqual(r.box, box);
});

test("slightly warmer lighting still passes on measurement alone", async () => {
  const a = await png(swatch(300, 300)), g = await png(swatch(300, 300, { light: 1.04 }));
  const r = await F.checkFidelity(a, g);
  assert.equal(r.verdict, "pass", JSON.stringify(r));
});

test("re-dyed product (crimson → blue) is rejected and the colour is named", async () => {
  const a = await png(swatch(300, 300)), g = await png(swatch(300, 300, { a: BLUE }));
  const r = await F.checkFidelity(a, g);
  assert.equal(r.verdict, "reject", JSON.stringify(r));
  assert.ok(r.reasons.some((x) => /Colours drift/.test(x)));
  assert.ok(r.worstColour && r.worstColour.deltaE > 15);
});

test("wrong motif with the same dyes does not pass", async () => {
  const a = await png(swatch(300, 300)), g = await png(swatch(300, 300, { pattern: "check" }));
  const r = await F.checkFidelity(a, g);
  assert.notEqual(r.verdict, "pass", JSON.stringify(r));
  assert.ok(r.components.orientation < 85 || r.components.texture < 85);
});

test("a plain fabric in place of a woven one is rejected", async () => {
  const a = await png(swatch(300, 300)), g = await png(swatch(300, 300, { pattern: "solid", b: GREEN }));
  const r = await F.checkFidelity(a, g);
  assert.equal(r.verdict, "reject", JSON.stringify(r));
});

test("a rotated product keeps its pattern signature", async () => {
  const a = await png(swatch(300, 300)), g = await sharp(a).rotate(90).png().toBuffer();
  const r = await F.checkFidelity(a, g);
  assert.ok(r.components.orientation >= 85, `orientation ${r.components.orientation}`);
  assert.equal(r.verdict, "pass");
});

test("judge saying 'different product' caps the score and rejects", async () => {
  const a = await png(swatch(300, 300));
  const judge = async () => ({ sameProduct: false, colour: 80, pattern: 30, shape: 40, details: 30, issues: ["The border motif is missing."], box: null });
  const r = await F.checkFidelity(a, a, { judge });
  assert.equal(r.verdict, "reject"); assert.ok(r.score <= 40);
  assert.ok(r.reasons.includes("The border motif is missing."));
});

test("a judge that throws is ignored, not fatal", async () => {
  const a = await png(swatch(200, 200));
  const r = await F.checkFidelity(a, a, { judge: async () => { throw new Error("vision down"); } });
  assert.equal(r.judged, false); assert.equal(r.verdict, "pass");
});

test("judge JSON is validated", () => {
  assert.equal(F.parseJudge(null), null);
  assert.equal(F.parseJudge({ same_product: "yes", colour: 1, pattern: 1, shape: 1, details: 1 }), null);
  assert.equal(F.parseJudge({ same_product: true, colour: 90, pattern: "x", shape: 1, details: 1 }), null);
  const ok = F.parseJudge({ same_product: true, color: 140, pattern: 88.6, shape: -3, details: "70", box: [0.1, 0.2, 0.5, 0.6], issues: ["  Border lighter  ", 4, ""] });
  assert.deepEqual(ok, { sameProduct: true, colour: 100, pattern: 89, shape: 0, details: 70, issues: ["Border lighter"], box: { x: 0.1, y: 0.2, w: 0.5, h: 0.6 } });
  assert.equal(F.parseJudge({ same_product: true, colour: 1, pattern: 1, shape: 1, details: 1, box: [0.9, 0.9, 0.5, 0.5] })!.box, null, "box outside the image");
});

test("approval gate: pass, review flag, reject block, owner override needs a reason", () => {
  assert.deepEqual(F.approvalGate({ verdict: "pass", score: 92 }, { role: "creative_editor" }).ok, true);
  const rv = F.approvalGate({ verdict: "review", score: 78 }, { role: "creative_editor" }); assert.ok(rv.ok && rv.flagged);
  assert.equal(F.approvalGate({ verdict: "reject", score: 50 }, { role: "creative_editor", override: "looks fine to me" }).ok, false);
  assert.equal(F.approvalGate({ verdict: "reject", score: 50 }, { role: "owner", override: "ok" }).ok, false, "reason too short");
  assert.equal(F.approvalGate({ verdict: "reject", score: 50 }, { role: "owner", override: "Lighting only; checked against the saree" }).ok, true);
  assert.equal(F.approvalGate(null, { role: "viewer" }).ok, true);
});

test("pattern lock puts the real product back into the scene and then passes", async () => {
  // cut-out: the swatch with a transparent backdrop
  const s = swatch(300, 300); for (let i = 0; i < 300 * 300; i++) if (s.data[i * 4] === 250 && s.data[i * 4 + 1] === 250) s.data[i * 4 + 3] = 0;
  const cutout = await png(s), original = await png(swatch(300, 300));
  const box = { x: 0.25, y: 0.2, w: 0.5, h: 0.5 };
  const badScene = await inScene(await png(swatch(300, 300, { a: BLUE })), [70, 60, 55], box);
  // the lock pipeline first asks the image model to clear the AI-drawn product, leaving the scene
  const clearedScene = await sharp({ create: { width: 600, height: 750, channels: 3, background: { r: 70, g: 60, b: 55 } } }).png().toBuffer();
  const locked = await F.lockComposite(cutout, clearedScene, box);
  const meta = await sharp(locked).metadata();
  assert.equal(meta.width, 600); assert.equal(meta.height, 750);
  const judge = async () => ({ sameProduct: true, colour: 95, pattern: 95, shape: 95, details: 95, issues: [], box });
  const before = await F.checkFidelity(original, badScene, { judge: async () => ({ ...(await judge()), colour: 30 }) });
  const after = await F.checkFidelity(original, locked, { judge });
  assert.equal(before.verdict, "reject");
  assert.equal(after.verdict, "pass", JSON.stringify(after));
});

test("real photo: JPEG re-compression and +4% exposure pass; a hue shift (re-dye) fails", async () => {
  const { readFile } = await import("node:fs/promises");
  for (const f of ["u_1515377905703-c4788e51af15.jpg", "u_1608571423902-eed4a5ad8108.jpg"]) {
    const src = await readFile(new URL(`../reels/public/samples/${f}`, import.meta.url));
    const recompressed = await sharp(src).modulate({ brightness: 1.04 }).jpeg({ quality: 70 }).toBuffer();
    const redyed = await sharp(src).modulate({ hue: 120 }).jpeg({ quality: 90 }).toBuffer();
    const ok = await F.checkFidelity(src, recompressed), bad = await F.checkFidelity(src, redyed);
    assert.equal(ok.verdict, "pass", f + " " + JSON.stringify(ok.components));
    assert.notEqual(bad.verdict, "pass", f + " " + JSON.stringify(bad.components));
    assert.ok(bad.meanDeltaE > ok.meanDeltaE * 3);
  }
});

test("publish gate: a rejected image needs an override recorded against that same report", async () => {
  const { fakeDb } = await import("./helpers/fakeDb.mts");
  const S = await import("../lib/fidelity/server.ts");
  const ws = "11111111-1111-1111-1111-111111111111", url = `/api/assets/file?p=${encodeURIComponent(ws + "/image/a.png")}`, path = ws + "/image/a.png";
  const db = fakeDb({ vx_fidelity: [{ id: "f-old", workspace_id: ws, asset_path: path, verdict: "reject", created_at: "2027-01-01" }], vx_approvals: [] });
  const c = { sb: db.sb, ws };
  await assert.rejects(() => S.assertPublishable(c, [url]), /failed the product check/);
  db.tables.vx_approvals.push({ id: "a1", workspace_id: ws, asset_path: path, fidelity_id: "f-old", override_reason: null });
  await assert.rejects(() => S.assertPublishable(c, [url]), "an approval without an override is not enough");
  db.tables.vx_approvals.push({ id: "a2", workspace_id: ws, asset_path: path, fidelity_id: "f-old", override_reason: "Lighting only, checked" });
  await S.assertPublishable(c, [url]);
  // a newer failed report needs its own override
  db.tables.vx_fidelity.push({ id: "f-new", workspace_id: ws, asset_path: path, verdict: "reject", created_at: "2027-02-01" });
  await assert.rejects(() => S.assertPublishable(c, [url]));
  // a passing re-check (e.g. after pattern lock) clears it; outside URLs and other workspaces are not looked up
  db.tables.vx_fidelity.push({ id: "f-pass", workspace_id: ws, asset_path: path, verdict: "pass", created_at: "2027-03-01" });
  await S.assertPublishable(c, [url, "https://cdn.example.com/x.jpg"]);
});

test("asset paths come only from app URLs", async () => {
  const S = await import("../lib/fidelity/server.ts");
  assert.equal(S.assetPath("/api/assets/file?p=ws%2Fimage%2Fa.png"), "ws/image/a.png");
  assert.equal(S.assetPath("https://cdn.shopify.com/a.jpg"), "");
});

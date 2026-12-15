/* Kathavi product-fidelity metrics (Release 1, "Product-True").
 *
 * Pure functions over raw RGBA pixels: no network, no image library, so every rule here is unit-tested.
 * The question they answer: does the product in an AI image still look like the product in the seller's photo?
 * Three location-free measures, each 0-100:
 *   colour      - the product's dominant colours (CIEDE2000 in Lab) are present in the generated product region
 *   texture     - rotation-invariant local binary patterns: weave, grain, print density
 *   orientation - gradient-direction histogram, aligned to its dominant angle: stripes, borders, ikat motifs
 * The server combines them with an optional vision judge (lib/fidelity/index.ts) into one score and a verdict. */

export type Raster = { width: number; height: number; data: Uint8Array | Uint8ClampedArray }; // RGBA, 4 bytes a pixel
export type Lab = [number, number, number];
export type Swatch = { lab: Lab; rgb: [number, number, number]; weight: number };

export const THRESHOLDS = { pass: 85, review: 70 } as const;
export type Verdict = "pass" | "review" | "reject";

/* ---------- colour science ---------- */

const srgbToLinear = (c: number) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const LIN = Array.from({ length: 256 }, (_, i) => srgbToLinear(i));

export function rgbToLab(r: number, g: number, b: number): Lab {
  const R = LIN[r], G = LIN[g], B = LIN[b];
  // sRGB D65 -> XYZ, normalised by the D65 white point
  const x = (R * 0.4124564 + G * 0.3575761 + B * 0.1804375) / 0.95047;
  const y = R * 0.2126729 + G * 0.7151522 + B * 0.072175;
  const z = (R * 0.0193339 + G * 0.119192 + B * 0.9503041) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const fx = f(x), fy = f(y), fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** CIEDE2000 colour difference (Sharma, Wu & Dalal 2005). ~1 is the smallest difference people notice. */
export function deltaE2000(a: Lab, b: Lab): number {
  const [L1, a1, b1] = a, [L2, a2, b2] = b;
  const deg = Math.PI / 180;
  const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2), Cm = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7)));
  const ap1 = (1 + G) * a1, ap2 = (1 + G) * a2;
  const Cp1 = Math.hypot(ap1, b1), Cp2 = Math.hypot(ap2, b2);
  const hp = (x: number, y: number) => { if (x === 0 && y === 0) return 0; const h = Math.atan2(y, x) / deg; return h >= 0 ? h : h + 360; };
  const hp1 = hp(ap1, b1), hp2 = hp(ap2, b2);
  const dL = L2 - L1, dC = Cp2 - Cp1;
  let dh = 0;
  if (Cp1 * Cp2 !== 0) { dh = hp2 - hp1; if (dh > 180) dh -= 360; else if (dh < -180) dh += 360; }
  const dH = 2 * Math.sqrt(Cp1 * Cp2) * Math.sin((dh / 2) * deg);
  const Lm = (L1 + L2) / 2, Cpm = (Cp1 + Cp2) / 2;
  let hm = hp1 + hp2;
  if (Cp1 * Cp2 !== 0) { if (Math.abs(hp1 - hp2) > 180) hm += hm < 360 ? 360 : -360; hm /= 2; }
  const T = 1 - 0.17 * Math.cos((hm - 30) * deg) + 0.24 * Math.cos(2 * hm * deg) + 0.32 * Math.cos((3 * hm + 6) * deg) - 0.2 * Math.cos((4 * hm - 63) * deg);
  const dTheta = 30 * Math.exp(-(((hm - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(Cpm ** 7 / (Cpm ** 7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lm - 50) ** 2) / Math.sqrt(20 + (Lm - 50) ** 2);
  const Sc = 1 + 0.045 * Cpm, Sh = 1 + 0.015 * Cpm * T;
  const Rt = -Math.sin(2 * dTheta * deg) * Rc;
  return Math.sqrt((dL / Sl) ** 2 + (dC / Sc) ** 2 + (dH / Sh) ** 2 + Rt * (dC / Sc) * (dH / Sh));
}

/* ---------- masks: which pixels belong to the product ---------- */

/** Product pixels. A cut-out (alpha) wins; otherwise pixels that differ from the photo's border colour (studio backdrop). */
export function productMask(img: Raster, tolerance = 7): Uint8Array {
  const { width: w, height: h, data } = img, n = w * h, mask = new Uint8Array(n);
  let transparent = 0;
  for (let i = 0; i < n; i++) if (data[i * 4 + 3] < 128) transparent++;
  if (transparent > n * 0.02) { for (let i = 0; i < n; i++) mask[i] = data[i * 4 + 3] >= 128 ? 1 : 0; return mask; }
  const bg = borderColour(img);
  if (!bg) { mask.fill(1); return mask; }
  for (let i = 0; i < n; i++) {
    const lab = rgbToLab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    mask[i] = deltaE2000(lab, bg) > tolerance ? 1 : 0;
  }
  // a photo that is all product (no backdrop) keeps everything
  let on = 0; for (let i = 0; i < n; i++) on += mask[i];
  if (on < n * 0.05) mask.fill(1);
  return mask;
}

/** The backdrop colour when the photo's border is one even colour (≥ 70% of border pixels within ΔE 6), else null. */
export function borderColour(img: Raster): Lab | null {
  const { width: w, height: h, data } = img, labs: Lab[] = [];
  const push = (x: number, y: number) => { const i = (y * w + x) * 4; labs.push(rgbToLab(data[i], data[i + 1], data[i + 2])); };
  const step = Math.max(1, Math.floor(Math.min(w, h) / 64));
  for (let x = 0; x < w; x += step) { push(x, 0); push(x, h - 1); }
  for (let y = 0; y < h; y += step) { push(0, y); push(w - 1, y); }
  const mean: Lab = [0, 0, 0]; labs.forEach((l) => { mean[0] += l[0]; mean[1] += l[1]; mean[2] += l[2]; });
  mean[0] /= labs.length; mean[1] /= labs.length; mean[2] /= labs.length;
  const close = labs.filter((l) => deltaE2000(l, mean) < 6).length;
  return close >= labs.length * 0.7 ? mean : null;
}

/* ---------- palette: deterministic k-means in Lab ---------- */

export function palette(img: Raster, mask: Uint8Array | null, k = 6, maxSamples = 6000): Swatch[] {
  const { width: w, height: h, data } = img, idx: number[] = [];
  for (let i = 0; i < w * h; i++) if (!mask || mask[i]) idx.push(i);
  if (!idx.length) return [];
  const stride = Math.max(1, Math.floor(idx.length / maxSamples));
  const pts: Lab[] = [], rgbs: [number, number, number][] = [];
  for (let j = 0; j < idx.length; j += stride) { const i = idx[j] * 4; pts.push(rgbToLab(data[i], data[i + 1], data[i + 2])); rgbs.push([data[i], data[i + 1], data[i + 2]]); }
  k = Math.min(k, pts.length);
  // k-means++ seeding with a fixed pseudo-random sequence: same photo, same palette, every run
  let seed = 0x9e3779b9; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const d2 = (a: Lab, b: Lab) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const cents: Lab[] = [pts[Math.floor(rnd() * pts.length)]];
  while (cents.length < k) {
    const dist = pts.map((p) => Math.min(...cents.map((c) => d2(p, c))));
    const sum = dist.reduce((s, v) => s + v, 0);
    if (sum === 0) break;
    let r = rnd() * sum, pick = 0; for (; pick < dist.length - 1 && r > dist[pick]; pick++) r -= dist[pick];
    cents.push(pts[pick]);
  }
  const assign = new Int32Array(pts.length);
  for (let it = 0; it < 12; it++) {
    let moved = 0;
    for (let p = 0; p < pts.length; p++) {
      let best = 0, bd = Infinity;
      for (let c = 0; c < cents.length; c++) { const d = d2(pts[p], cents[c]); if (d < bd) { bd = d; best = c; } }
      if (assign[p] !== best) { assign[p] = best; moved++; }
    }
    const acc = cents.map(() => [0, 0, 0, 0]);
    for (let p = 0; p < pts.length; p++) { const a = acc[assign[p]]; a[0] += pts[p][0]; a[1] += pts[p][1]; a[2] += pts[p][2]; a[3]++; }
    acc.forEach((a, c) => { if (a[3]) cents[c] = [a[0] / a[3], a[1] / a[3], a[2] / a[3]]; });
    if (!moved && it) break;
  }
  const out: Swatch[] = cents.map((lab) => ({ lab, rgb: [0, 0, 0] as [number, number, number], weight: 0 }));
  const rs = cents.map(() => [0, 0, 0]);
  for (let p = 0; p < pts.length; p++) { const c = assign[p]; out[c].weight++; rs[c][0] += rgbs[p][0]; rs[c][1] += rgbs[p][1]; rs[c][2] += rgbs[p][2]; }
  out.forEach((s, c) => { if (s.weight) s.rgb = [Math.round(rs[c][0] / s.weight), Math.round(rs[c][1] / s.weight), Math.round(rs[c][2] / s.weight)]; s.weight /= pts.length; });
  return out.filter((s) => s.weight > 0.01).sort((a, b) => b.weight - a.weight);
}

/** How far the generated product's colours drift from the original's: weight-averaged nearest ΔE2000. */
export function paletteDrift(original: Swatch[], generated: Swatch[]): { meanDeltaE: number; worst: { from: Swatch; deltaE: number } | null } {
  if (!original.length || !generated.length) return { meanDeltaE: 100, worst: null };
  let sum = 0, wsum = 0, worst: { from: Swatch; deltaE: number } | null = null;
  for (const o of original) {
    const d = Math.min(...generated.map((g) => deltaE2000(o.lab, g.lab)));
    sum += d * o.weight; wsum += o.weight;
    if (o.weight >= 0.08 && (!worst || d > worst.deltaE)) worst = { from: o, deltaE: d };
  }
  return { meanDeltaE: sum / wsum, worst };
}

/** ΔE ≤ 2 reads as the same colour (100); 12 is clearly a different dye (40); beyond that it falls fast. */
export function colourScore(meanDeltaE: number): number {
  if (meanDeltaE <= 2) return 100;
  if (meanDeltaE <= 12) return Math.round(100 - ((meanDeltaE - 2) / 10) * 60);
  return Math.max(0, Math.round(40 - (meanDeltaE - 12) * 4));
}

/* ---------- texture: rotation-invariant uniform LBP ---------- */

export function grey(img: Raster): Float32Array {
  const { width: w, height: h, data } = img, g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  return g;
}

/** 10-bin histogram of rotation-invariant uniform LBP(8,1) codes over masked pixels (bins 0-8 uniform, 9 = the rest). */
export function lbpHistogram(img: Raster, mask: Uint8Array | null): number[] {
  const { width: w, height: h } = img, g = grey(img), hist = new Array(10).fill(0);
  const off = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
  let n = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x; if (mask && !mask[i]) continue;
    const c = g[i]; let bits = 0, prev = g[(y + off[7][1]) * w + x + off[7][0]] >= c + 2 ? 1 : 0, trans = 0, ones = 0;
    for (let k = 0; k < 8; k++) { const b = g[(y + off[k][1]) * w + x + off[k][0]] >= c + 2 ? 1 : 0; if (b !== prev) trans++; prev = b; ones += b; bits |= b << k; }
    hist[trans <= 2 ? ones : 9]++; n++;
  }
  return n ? hist.map((v) => v / n) : hist;
}

/** 18-bin, magnitude-weighted histogram of gradient direction (0-180°), soft-binned so a few degrees of drift do not
 *  jump a bin. Pixels on the product's outline are skipped: the silhouette is not the pattern. */
export function orientationHistogram(img: Raster, mask: Uint8Array | null, bins = 18): number[] {
  const { width: w, height: h } = img, g = grey(img), hist = new Array(bins).fill(0);
  const inside = (i: number) => !mask || (mask[i] && mask[i - 1] && mask[i + 1] && mask[i - w] && mask[i + w]);
  let total = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x; if (!inside(i)) continue;
    const gx = g[i + 1] - g[i - 1], gy = g[i + w] - g[i - w], m = Math.hypot(gx, gy);
    if (m < 8) continue; // ignore sensor noise and flat cloth
    let a = Math.atan2(gy, gx) * 180 / Math.PI; if (a < 0) a += 180; if (a >= 180) a -= 180;
    const pos = (a / 180) * bins - 0.5, lo = Math.floor(pos), frac = pos - lo;
    hist[(lo + bins) % bins] += m * (1 - frac); hist[(lo + 1) % bins] += m * frac; total += m;
  }
  return total ? hist.map((v) => v / total) : hist;
}

/** Orientation similarity at the best circular alignment: a product shown rotated keeps its pattern signature. */
export function orientationScore(a: number[], b: number[]): number {
  if (!a.some((v) => v > 0) || !b.some((v) => v > 0)) return a.some((v) => v > 0) === b.some((v) => v > 0) ? 100 : 0;
  let best = Infinity;
  for (let s = 0; s < b.length; s++) best = Math.min(best, chiSquare(a, b.slice(s).concat(b.slice(0, s))));
  return Math.max(0, Math.round(100 * (1 - Math.min(1, best * 2.2))));
}

/** Chi-square distance between two normalised histograms, 0 (same) to 1 (disjoint). */
export function chiSquare(a: number[], b: number[]): number {
  let s = 0; for (let i = 0; i < a.length; i++) { const t = a[i] + b[i]; if (t > 0) s += (a[i] - b[i]) ** 2 / t; }
  return s / 2;
}
export const histScore = (a: number[], b: number[]) => Math.max(0, Math.round(100 * (1 - Math.min(1, chiSquare(a, b) * 2.2))));

/* ---------- combining ---------- */

export type Components = { colour: number; texture: number; orientation: number };
export type Judge = { sameProduct: boolean; colour: number; pattern: number; shape: number; details: number; issues: string[] };

export const WEIGHTS = { colour: 0.45, texture: 0.35, orientation: 0.2 } as const;

export function measuredScore(c: Components) {
  return Math.round(c.colour * WEIGHTS.colour + c.texture * WEIGHTS.texture + c.orientation * WEIGHTS.orientation);
}

/** One score and a verdict. A judge that says it is a different product, or a colour drift a buyer would notice, always rejects. */
export function combine(c: Components, judge: Judge | null, meanDeltaE: number, worstDeltaE = 0): { score: number; verdict: Verdict; reasons: string[] } {
  const measured = measuredScore(c), reasons: string[] = [];
  let score = measured;
  if (judge) {
    const j = Math.round(judge.colour * 0.3 + judge.pattern * 0.35 + judge.shape * 0.2 + judge.details * 0.15);
    score = Math.round(measured * 0.5 + j * 0.5);
    if (!judge.sameProduct) { reasons.push("The image shows a different product from your photo."); score = Math.min(score, 40); }
    for (const i of judge.issues.slice(0, 5)) reasons.push(i);
  }
  if (meanDeltaE > 15) { reasons.push(`Colours drift far from your photo (ΔE ${meanDeltaE.toFixed(1)}).`); score = Math.min(score, THRESHOLDS.review - 1); }
  else if (c.colour < 70) reasons.push(`Colours drift from your photo (ΔE ${meanDeltaE.toFixed(1)}).`);
  // one main colour re-dyed is visible to a buyer even when the average looks fine (a small product in a dark photo)
  if (worstDeltaE > 25) { reasons.push(`One of the product's main colours has changed (ΔE ${worstDeltaE.toFixed(1)}).`); score = Math.min(score, THRESHOLDS.review - 1); }
  else if (worstDeltaE > 10) { reasons.push(`One of the product's main colours has shifted (ΔE ${worstDeltaE.toFixed(1)}).`); score = Math.min(score, THRESHOLDS.pass - 1); }
  if (c.texture < 60) reasons.push("The weave or surface texture looks different.");
  if (c.orientation < 60) reasons.push("The pattern's lines and borders do not match.");
  // an average must not hide one clear failure: a pattern or texture this far off can never pass unreviewed
  if (Math.min(c.texture, c.orientation, c.colour) < 60) score = Math.min(score, THRESHOLDS.pass - 1);
  const verdict: Verdict = score >= THRESHOLDS.pass ? "pass" : score >= THRESHOLDS.review ? "review" : "reject";
  return { score: Math.max(0, Math.min(100, score)), verdict, reasons: [...new Set(reasons)] };
}

/** Full measurement. `region` (0-1 box) crops the generated image to the product. Both products are then brought to the
 *  same pixel scale, so a weave photographed close up and the same weave in a wide lifestyle shot compare like for like. */
export function measure(original: Raster, generated: Raster, region?: { x: number; y: number; w: number; h: number }) {
  let gen = region ? crop(generated, region) : generated;
  const om = productMask(original);
  let gm = productMask(gen);
  const ob = maskBounds(om, original.width, original.height), gb = maskBounds(gm, gen.width, gen.height);
  if (ob && gb) {
    const k = Math.sqrt((ob.w * ob.h) / (gb.w * gb.h));
    if (Math.abs(k - 1) > 0.08) { gen = resample(gen, Math.max(8, Math.round(gen.width * k)), Math.max(8, Math.round(gen.height * k))); gm = productMask(gen); }
  }
  const op = palette(original, om), gp = palette(gen, gm);
  const drift = paletteDrift(op, gp);
  const components: Components = {
    colour: colourScore(drift.meanDeltaE),
    texture: histScore(lbpHistogram(original, om), lbpHistogram(gen, gm)),
    orientation: orientationScore(orientationHistogram(original, om), orientationHistogram(gen, gm)),
  };
  return { components, meanDeltaE: drift.meanDeltaE, worst: drift.worst, originalPalette: op.slice(0, 5), generatedPalette: gp.slice(0, 5) };
}

/** Pixel bounds of a mask, or null when it is empty. */
export function maskBounds(mask: Uint8Array, w: number, h: number) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Bilinear resample (area-averaged when shrinking by more than 2x, so fine weaves do not alias). */
export function resample(img: Raster, W: number, H: number): Raster {
  let src = img;
  while (src.width / W > 2 || src.height / H > 2) src = halve(src);
  const out = new Uint8Array(W * H * 4), sx = src.width / W, sy = src.height / H;
  for (let y = 0; y < H; y++) {
    const fy = Math.min(src.height - 1, Math.max(0, (y + 0.5) * sy - 0.5)), y0 = Math.floor(fy), y1 = Math.min(src.height - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < W; x++) {
      const fx = Math.min(src.width - 1, Math.max(0, (x + 0.5) * sx - 0.5)), x0 = Math.floor(fx), x1 = Math.min(src.width - 1, x0 + 1), tx = fx - x0;
      for (let ch = 0; ch < 4; ch++) {
        const p = (yy: number, xx: number) => src.data[(yy * src.width + xx) * 4 + ch];
        out[(y * W + x) * 4 + ch] = Math.round((p(y0, x0) * (1 - tx) + p(y0, x1) * tx) * (1 - ty) + (p(y1, x0) * (1 - tx) + p(y1, x1) * tx) * ty);
      }
    }
  }
  return { width: W, height: H, data: out };
}
function halve(img: Raster): Raster {
  const W = Math.max(1, img.width >> 1), H = Math.max(1, img.height >> 1), out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let ch = 0; ch < 4; ch++) {
    const p = (yy: number, xx: number) => img.data[(Math.min(img.height - 1, yy) * img.width + Math.min(img.width - 1, xx)) * 4 + ch];
    out[(y * W + x) * 4 + ch] = (p(2 * y, 2 * x) + p(2 * y, 2 * x + 1) + p(2 * y + 1, 2 * x) + p(2 * y + 1, 2 * x + 1)) >> 2;
  }
  return { width: W, height: H, data: out };
}

/** Crop with a box in 0-1 coordinates (as the vision judge returns), clamped to the image. */
export function crop(img: Raster, r: { x: number; y: number; w: number; h: number }): Raster {
  const x0 = Math.max(0, Math.floor(r.x * img.width)), y0 = Math.max(0, Math.floor(r.y * img.height));
  const x1 = Math.min(img.width, Math.ceil((r.x + r.w) * img.width)), y1 = Math.min(img.height, Math.ceil((r.y + r.h) * img.height));
  const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0), out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) out.set(img.data.subarray(((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x0 + w) * 4), y * w * 4);
  return { width: w, height: h, data: out };
}

export const hex = (rgb: [number, number, number]) => "#" + rgb.map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase();

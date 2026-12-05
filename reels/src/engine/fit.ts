/** Deterministic text fitting: wraps words and finds the largest size that fits a box. */
import {stack} from './fonts';
let ctx: CanvasRenderingContext2D | null = null;
const getCtx = () => {
  if (!ctx) ctx = document.createElement('canvas').getContext('2d');
  return ctx!;
};

export type FontSpec = {family: string; weight: string | number; style?: 'normal' | 'italic'; tracking?: number; lineHeight: number; transform?: 'uppercase' | 'none'};

const measure = (text: string, size: number, f: FontSpec) => {
  const c = getCtx();
  c.font = `${f.style ?? 'normal'} ${f.weight} ${size}px ${stack(f.family)}`;
  const w = c.measureText(text).width;
  return w + (f.tracking ?? 0) * size * Math.max(0, text.length - 1);
};

export const wrap = (text: string, size: number, maxWidth: number, f: FontSpec) => {
  const t = f.transform === 'uppercase' ? text.toUpperCase() : text;
  const words = t.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const cand = line ? line + ' ' + w : w;
    if (measure(cand, size, f) <= maxWidth || !line) line = cand;
    else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  const widest = Math.max(0, ...lines.map((l) => measure(l, size, f)));
  return {lines, widest};
};

export type Fitted = {size: number; lines: string[]; overflow: boolean; height: number; lineHeight: number; tracking: number; weight: string | number};

/* Indian scripts carry vowel signs above and below the letters: Latin display leading (0.9-1.1) makes lines collide, and
   letter-spacing pulls conjuncts apart. Text with any Indian letter gets at least 1.32 leading and no tracking. */
export const INDIC = /[\u0900-\u0DFF]/;
export const INDIC_LINE_HEIGHT = 1.32;
const HEAVY = /Anton|Bebas|Archivo Black|Unbounded|Syne/;
export const forScript = (text: string, f: FontSpec): FontSpec =>
  INDIC.test(text)
    ? {...f, lineHeight: Math.max(f.lineHeight, INDIC_LINE_HEIGHT), tracking: 0, transform: 'none', weight: HEAVY.test(f.family) ? 700 : f.weight}
    : f;

const cache = new Map<string, Fitted>();
export const fit = (text: string, spec: FontSpec, box: {w: number; h: number}, maxSize: number, minSize: number, maxLines = 4): Fitted => {
  const f = forScript(text, spec);
  const key = [text, f.family, f.weight, f.style, f.tracking, f.lineHeight, f.transform, box.w, box.h, maxSize, minSize, maxLines].join('|');
  const hit = cache.get(key);
  if (hit) return hit;
  let lo = minSize, hi = maxSize, best: Fitted | null = null;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    const {lines, widest} = wrap(text, mid, box.w, f);
    const h = lines.length * mid * f.lineHeight;
    const ok = widest <= box.w + 0.5 && h <= box.h && lines.length <= maxLines;
    if (ok) {
      best = {size: mid, lines, overflow: false, height: h, lineHeight: f.lineHeight, tracking: f.tracking ?? 0, weight: f.weight};
      lo = mid;
    } else hi = mid;
  }
  if (!best) {
    const {lines} = wrap(text, minSize, box.w, f);
    best = {size: minSize, lines, overflow: true, height: lines.length * minSize * f.lineHeight, lineHeight: f.lineHeight, tracking: f.tracking ?? 0, weight: f.weight};
  }
  best.size = Math.floor(best.size);
  cache.set(key, best);
  return best;
};

/** Collected by the QA run: any text that could not fit at its minimum size. */
export const overflowLog: string[] = [];

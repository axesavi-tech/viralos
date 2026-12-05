// Release 2 render QA: the same reel in all nine Indian languages, two themes (a serif and a sans), first and last scenes.
// Fails on any text that does not fit its box. Writes stills to out/indic/ and a contact sheet for a human look.
import {bundle} from '@remotion/bundler';
import {renderStill, selectComposition} from '@remotion/renderer';
import path from 'node:path';
import fs from 'node:fs';
import {plan} from '../src/engine/planner';
import {BRIEFS} from '../src/samples';
import {INDIC_COPY} from '../src/samples-indic';
import {timeline} from './timeline.mjs';

const chrome = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const themes = (process.env.THEMES || 'quiet-luxury,kinetic-type').split(',');
const langs = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(INDIC_COPY);
const serveUrl = await bundle({entryPoint: path.resolve('src/Root.tsx'), publicDir: path.resolve('public')});
fs.mkdirSync('out/indic', {recursive: true});
const base = BRIEFS.kaapiyo; // local photos: no network needed
const failures: string[] = [], files: string[] = [];
for (const lang of langs) for (const themeId of themes) {
  const copy = INDIC_COPY[lang];
  const spec = plan({...base, ...copy, brand: {...base.brand, name: 'Iraaya', handle: '@iraaya_luxe'}, themeId, durationSec: 15, media: base.media} as any);
  const comp = await selectComposition({serveUrl, id: 'Reel', inputProps: spec as any, browserExecutable: chrome});
  const tl = timeline(spec);
  for (const [i, s] of [[0, tl[0]], [tl.length - 1, tl[tl.length - 1]]] as const) {
    const out = `out/indic/${lang}__${themeId}__${i}.jpg`;
    const overflow: string[] = [];
    await renderStill({serveUrl, composition: comp, inputProps: spec as any, frame: Math.min(comp.durationInFrames - 1, s.from + Math.round(s.dur * 0.85)), output: out, imageFormat: 'jpeg', jpegQuality: 80, scale: 0.35, browserExecutable: chrome,
      onBrowserLog: (l) => { if (l.text.startsWith('QA_OVERFLOW')) overflow.push(l.text.slice(12)); }});
    files.push(out);
    if (overflow.length) failures.push(`${lang} ${themeId} scene ${i}: ${overflow.join(' | ')}`);
  }
  console.log('rendered', lang, themeId);
}
fs.writeFileSync('out/indic/files.json', JSON.stringify(files));
if (failures.length) { console.error('TEXT OVERFLOW\n' + failures.join('\n')); process.exit(1); }
console.log(`indic render QA: ${files.length} stills, 0 overflow`);

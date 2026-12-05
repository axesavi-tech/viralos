// Lists every studio template (id, kind, family, tags, signature) from index.html and kc.js. Used by the curation script and tests.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));
export function inventory() {
  const src = readFileSync(root + "public/studio/index.html", "utf8") + "\n" + readFileSync(root + "public/studio/kc.js", "utf8");
  const out = [], re = /\b(R|Po|KC|KP)\(\{id:'([^']+)'([^]*?)(?=\b(?:R|Po|KC|KP)\(\{id:'|$)/g;
  let m;
  while ((m = re.exec(src))) {
    const body = m[3].slice(0, 900);
    const pick = (k) => (body.match(new RegExp(`\\b${k}:'([^']*)'`)) || [])[1] || "";
    const tags = ((body.match(/\btags:\[([^\]]*)\]/) || [])[1] || "").split(",").map((s) => s.trim().replace(/^'|'$/g, "")).filter(Boolean);
    out.push({ id: m[2], kind: m[1] === "R" || m[1] === "KC" ? "reel" : "post", name: pick("name"), fam: pick("fam") || pick("cat") || "Classic", tags, sig: /\bsig:1\b|\bsig:true\b/.test(body), multi: Number((body.match(/\bmulti:(\d)/) || [])[1] || 1) });
  }
  return out;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const inv = inventory(), by = {};
  inv.forEach((t) => { const k = t.kind + " · " + t.fam; by[k] = (by[k] || 0) + 1; });
  console.log(inv.length, "templates;", inv.filter((t) => t.kind === "reel").length, "reels;", inv.filter((t) => t.sig).length, "signature");
  console.log(Object.entries(by).sort().map(([k, v]) => `${k}: ${v}`).join("\n"));
}

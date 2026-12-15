import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/* Real-browser check of public/studio/bharat-fonts.js: canvas templates draw Indian scripts with the Noto faces
   (pixel-identical to drawing with Noto directly), and Latin text is untouched. Skips when Chrome is not installed. */
const CHROME = process.env.CHROME_PATH || ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync);
const root = fileURLToPath(new URL("../..", import.meta.url));

test("canvas templates render all scripts through Noto, Latin unchanged", { skip: !CHROME && "Chrome not installed" }, async () => {
  const types: Record<string, string> = { html: "text/html", js: "text/javascript", woff2: "font/woff2" };
  const srv = createServer(async (req, res) => {
    let body: Buffer, p = "";
    try { p = decodeURIComponent(new URL(req.url!, "http://x").pathname); if (p.includes("..")) throw 0; body = await readFile(root + p.slice(1)); }
    catch { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "content-type": types[p.split(".").pop()!] || "application/octet-stream" }); res.end(body);
  }).listen(0, "127.0.0.1");
  await new Promise((r) => srv.once("listening", r));
  const port = (srv.address() as any).port;
  try {
    const dom: string = await new Promise((resolve, reject) => execFile(CHROME!, ["--headless=new", "--no-sandbox", "--disable-gpu", "--virtual-time-budget=8000", "--dump-dom", `http://127.0.0.1:${port}/tests/browser/indic-canvas.html`], { timeout: 60000 }, (e, out) => (e ? reject(e) : resolve(out))));
    const m = dom.match(/RESULT (\{.*\})/); assert.ok(m, "page did not finish");
    const r = JSON.parse(m![1]);
    for (const [script, v] of Object.entries<any>(r.res)) {
      assert.ok(v.shimMatchesNoto, `${script} not drawn with Noto`);
      assert.ok(v.differsWithoutShim, `${script}: shim made no difference`);
    }
    assert.ok(r.res.Tamil.fontString.includes('Manrope, "Noto Sans') && !r.res.Tamil.fontString.includes("Noto Serif"), "sans template must get sans fallbacks");
    assert.ok(r.latinUnchanged);
  } finally { srv.close(); }
});

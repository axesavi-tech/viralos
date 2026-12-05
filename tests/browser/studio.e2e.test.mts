import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/* End-to-end: the real studio (public/studio) in headless Chrome against a mock Kathavi API.
   Covers curated templates, the canvas font shim, the item drawer additions, the product-check approval gate and owner
   override, transcreation into a new Odia post, the festive calendar (real planner), Settings cards and Shopify linking. */
const CHROME = process.env.CHROME_PATH || ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync);
const root = fileURLToPath(new URL("../../public/", import.meta.url));

test("studio: Releases 1-2 flows work end to end in a real browser", { skip: !CHROME && "Chrome not installed", timeout: 120_000 }, async () => {
  const { plan } = await import("../../lib/festive.ts");
  const puppeteer = (await import("puppeteer-core")).default;
  const calls: { path: string; body: any }[] = [];
  const json = (res: any, status: number, body: any) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  const ME = { user: { id: "u1", email: "owner@iraaya.com" }, role: "owner", workspace: { id: "11111111-1111-1111-1111-111111111111", name: "Iraaya", plan: "free", plan_until: null }, balance: 900, isAdmin: false,
    rates: { fidelity_lock: 8, transcreate: 3, image: 12, studio_ai: 6 }, plans: { tiers: {} }, products: {}, members: [{ user_id: "u1", role: "owner", email: "owner@iraaya.com" }], invites: [], connections: [], voices: [], ledger: [], payments: [],
    gateways: { razorpay: false, stripe: false }, providers: {} };
  const srv = createServer(async (req, res) => {
    const u = new URL(req.url!, "http://x"); let raw = ""; for await (const ch of req) raw += ch;
    const body = raw && (req.headers["content-type"] || "").includes("json") ? JSON.parse(raw) : null;
    if (u.pathname.startsWith("/api/")) {
      calls.push({ path: u.pathname + u.search, body });
      switch (u.pathname) {
        case "/api/me": return json(res, 200, ME);
        case "/api/docs": return json(res, 200, req.method === "GET" ? { docs: [] } : { ok: true });
        case "/api/events": case "/api/memory": return json(res, 200, u.pathname === "/api/memory" && req.method === "GET" ? { profile: { prefer: [], avoid: [], signals: 0 }, prompt: "", recent: [] } : { ok: true });
        case "/api/fidelity/approve":
          return body.override ? json(res, 200, { ok: true, approvals: [] }) : json(res, 409, { error: "This image fails the product check. Use the pattern-locked version, regenerate, or ask an owner to override with a reason.", code: "fidelity_blocked" });
        case "/api/lang/transcreate":
          return json(res, 200, { credits: 3, note: "", results: body.to.map((l: string) => ({ language: l, name: l === "or" ? "Odia" : l, native: l === "or" ? "ଓଡ଼ିଆ" : l, ok: true, attempts: 1, problems: [],
            copy: { headline: "Iraaya ଦୀପାବଳି", caption: "ଶୁଭ ଦୀପାବଳି! Iraaya ର ହାତ ବୁଣା ସମ୍ବଲପୁରୀ ଶାଢ଼ୀ।", cta: "ଦେଖନ୍ତୁ", hashtags: ["#Iraaya"] } })) });
        case "/api/festive": {
          const q = u.searchParams;
          return json(res, 200, plan({ categories: q.get("categories")!.split(",") as any, regions: (q.get("regions") || "").split(",").filter(Boolean) as any, from: q.get("from")!, to: q.get("to")!, shipDays: +q.get("shipDays")!, perDay: +q.get("perDay")!, weddings: q.get("weddings") !== "0" }));
        }
        case "/api/partner": return json(res, 200, { partner: null });
        case "/api/whatsapp": return json(res, 200, { whatsapp: null });
        case "/api/shopify/link": return json(res, 200, { ok: true, shop: "iraaya.myshopify.com", label: "Iraaya" });
        default: return json(res, 404, { error: "not mocked: " + u.pathname });
      }
    }
    try { const f = await readFile(root + decodeURIComponent(u.pathname).replace(/^\/+/, "").replace(/\.\./g, ""));
      const ext = u.pathname.split(".").pop()!; res.writeHead(200, { "content-type": { html: "text/html", js: "text/javascript", css: "text/css", woff2: "font/woff2", png: "image/png", jpg: "image/jpeg" }[ext] || "application/octet-stream" }); res.end(f); }
    catch { res.writeHead(404); res.end(); }
  }).listen(0, "127.0.0.1");
  await new Promise((r) => srv.once("listening", r));
  const base = `http://127.0.0.1:${(srv.address() as any).port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox", "--disable-gpu"] });
  const pageErrors: string[] = [];
  try {
    const page = await browser.newPage();
    /* click once the element is really on top (the item drawer slides away with a CSS transition) */
    const clickFree = async (sel: string) => {
      await page.waitForFunction((s) => { const el = document.querySelector(s); if (!el) return false; el.scrollIntoView({ block: "center" }); const r = el.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!top && (top === el || el.contains(top)); }, { timeout: 5000 }, sel);
      await page.click(sel);
    };
    page.on("pageerror", (e) => pageErrors.push(String(e)));
    await page.setRequestInterception(true);
    page.on("request", (r) => (/^https?:\/\/(127\.0\.0\.1|localhost)/.test(r.url()) || r.url().startsWith("data:") || r.url().startsWith("blob:") ? r.continue() : r.abort())); // offline: no Google Fonts, CDNs
    await page.goto(base + "/studio/index.html#shopify-link=" + encodeURIComponent("signed.link"), { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => !!(window as any).VIRALOS && !!(window as any).KATHAVI_CURATED, { timeout: 30000 });
    await page.waitForFunction(() => document.querySelector("[data-go=festive]") || (window as any).VIRALOS.NAV.some((n: any) => n[0] === "festive"), { timeout: 10000 });

    // R1: curated 100 templates; R2: canvas shim
    const tpl = await page.evaluate(() => { const V = (window as any).VIRALOS; return { reels: V.tplList("reel").length, posts: V.tplList("post").length,
      font: (() => { const g = document.createElement("canvas").getContext("2d")!; g.font = '600 40px "Cormorant Garamond", serif'; return g.font; })() }; });
    assert.equal(tpl.reels, 50); assert.equal(tpl.posts, 50);
    assert.match(tpl.font, /"Noto Serif Oriya".*serif$/, "Indic faces sit before the generic family");

    // Shopify link from the install redirect
    await page.waitForFunction(() => !location.hash.includes("shopify-link"), { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 500));
    assert.ok(calls.some((c) => c.path === "/api/shopify/link" && c.body.link === "signed.link"));

    // seed a brand, a campaign and a generated post with a failed AI image
    await page.evaluate(() => {
      const V = (window as any).VIRALOS, S = V.Store;
      S.put({ id: "b_iraaya", type: "brand", name: "Iraaya", handle: "@iraaya_luxe", vault: { photos: [], taglines: [] }, dna: {}, genome: {}, products_list: [], created: Date.now() });
      S.put({ id: "c_diwali", type: "campaign", brandId: "b_iraaya", name: "Diwali 2027", objective: "Sales", channels: ["Instagram"], duration: 30, start: "2027-10-01", created: Date.now() });
      S.put({ id: "i_diwali_1", type: "item", campaignId: "c_diwali", n: 1, format: "post", date: "2027-10-20", platform: "Instagram", status: "Generated", headline: "Woven for Diwali", caption: "Handwoven Sambalpuri sarees by Iraaya.", cta: "Shop the edit", hashtags: ["Iraaya"], created: Date.now() });
      V.Session.assets.set("i_diwali_1", [{ kind: "image", ai: true, url: "/media/og.jpg", serverUrl: "/api/assets/file?p=11111111-1111-1111-1111-111111111111%2Fimage%2Fa.png", original: "/media/og.jpg", name: "a.png",
        fidelity: { score: 52, verdict: "reject", reasons: ["One of the product's main colours has changed (ΔE 31.0)."], components: { colour: 40, texture: 70, orientation: 50 }, palettes: { original: ["#961428"], generated: ["#1E3CA0"] }, judged: true, box: null } }]);
      V.cur.brand = "b_iraaya"; V.cur.camp = "c_diwali";
      V.ACT.open({ dataset: { id: "i_diwali_1" } });
    });
    await page.waitForSelector("#kvItemBox", { timeout: 5000 });
    if (process.env.SHOTS) await page.screenshot({ path: "/tmp/drawer.png" });
    const badge = await page.$eval("#kvItemBox [data-act=kvfid]", (b) => b.textContent);
    assert.match(badge!, /Product changed · 52\/100/);

    // approve is blocked by the product check
    await page.click('#vxDrawer [data-act="approve1"]');
    await page.waitForSelector("#kvDlg[open] form[data-form=kvoverride]", { timeout: 5000 });
    assert.equal(await page.evaluate(() => (window as any).VIRALOS.Store.get("i_diwali_1").status), "Generated");
    // owner override with a reason approves it, and the reason reaches the server
    await page.type("#kvOvr", "Only the lighting differs; checked against the saree");
    await page.click("#kvDlg form[data-form=kvoverride] button[type=submit]");
    await page.waitForFunction(() => (window as any).VIRALOS.Store.get("i_diwali_1").status === "Approved", { timeout: 5000 });
    assert.ok(calls.some((c) => c.path === "/api/fidelity/approve" && c.body.override === "Only the lighting differs; checked against the saree"));

    // Indian languages: an Odia version becomes its own post
    await page.evaluate(() => (window as any).VIRALOS.ACT.open({ dataset: { id: "i_diwali_1" } }));
    await page.waitForSelector("#kvItemBox [data-act=kvlangopen]");
    await page.click("#kvItemBox [data-act=kvlangopen]");
    await page.waitForSelector('#kvDlg[open] input[value="or"]');
    await page.click('#kvDlg input[value="or"]');
    await page.click("#kvDlg form[data-form=kvlang] button[type=submit]");
    await page.waitForSelector('#kvLangOut [data-act=kvlangpost][data-l="or"]', { timeout: 5000 });
    if (process.env.SHOTS) await page.screenshot({ path: "/tmp/langs.png" });
    const sent = calls.find((c) => c.path === "/api/lang/transcreate")!.body;
    assert.deepEqual(sent.to, ["or"]); assert.equal(sent.brand, "Iraaya"); assert.equal(sent.source.headline, "Woven for Diwali");
    await page.click('#kvLangOut [data-act=kvlangpost][data-l="or"]');
    const odia = await page.evaluate(() => (window as any).VIRALOS.Store.get("i_diwali_1_or"));
    assert.equal(odia.language, "or"); assert.match(odia.caption, /ସମ୍ବଲପୁରୀ/); assert.equal(odia.status, "Generated");
    await page.evaluate(() => (document.querySelector("#kvDlg") as HTMLDialogElement).close());

    // festive calendar: real planner behind the mock route, then into the campaign
    await page.evaluate(() => { const V = (window as any).VIRALOS; V.ACT.closedrawer?.({ dataset: {} }); V.go("festive"); });
    await page.waitForSelector("#view-festive form[data-form=kvfest]");
    await page.evaluate(() => { const f = document.querySelector("#view-festive form") as HTMLFormElement;
      (f.querySelector('input[name=reg][value="OD"]') as HTMLInputElement).checked = true;
      (f.querySelector("input[name=from]") as HTMLInputElement).value = "2027-08-15"; (f.querySelector("input[name=to]") as HTMLInputElement).value = "2027-11-15"; });
    await clickFree("#view-festive form[data-form=kvfest] button[type=submit]");
    await page.waitForSelector("#kvFestOut [data-act=kvfestadd]", { timeout: 10000 });
    if (process.env.SHOTS) await page.screenshot({ path: "/tmp/festive.png", fullPage: false });
    const text = await page.$eval("#kvFestOut", (e) => e.textContent || "");
    if (process.env.SHOTS) { await page.$eval("#kvFestOut", (e) => e.scrollIntoView()); await page.screenshot({ path: "/tmp/festlist.png" }); }
    for (const m of ["Nuakhai", "Durga Puja", "Diwali"]) assert.ok(text.includes(m), m);
    assert.match(text, /ଓଡ଼ିଆ/, "Odia suggested for an Odisha brand");
    const before = await page.evaluate(() => (window as any).VIRALOS.items().length);
    await clickFree("#kvFestOut [data-act=kvfestadd]");
    const after = await page.evaluate(() => (window as any).VIRALOS.items().length);
    assert.ok(after > before + 5, `${before} -> ${after}`);
    await clickFree("#kvFestOut [data-act=kvfestadd]");
    assert.equal(await page.evaluate(() => (window as any).VIRALOS.items().length), after, "adding twice does not duplicate");

    // Settings: WhatsApp and design-partner cards
    await page.evaluate(() => (window as any).VIRALOS.go("account"));
    await page.waitForSelector("#kvWa form[data-form=kvwa]", { timeout: 10000 });
    await page.waitForSelector("#kvPartner form[data-form=kvpartner]", { timeout: 10000 });

    // product events were sent, with only known names
    await new Promise((r) => setTimeout(r, 1800));
    const names = calls.filter((c) => c.path === "/api/events").flatMap((c) => c.body.events.map((e: any) => e.name));
    assert.ok(names.includes("studio_opened"));
    assert.deepEqual(pageErrors, [], "no uncaught errors in the page");
  } finally { await browser.close(); srv.close(); }
});

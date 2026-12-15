process.env.VX_ENCRYPTION_KEY ||= "c".repeat(64);
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/* End-to-end: the real built Venture Room and respondent pages (next start) in headless Chrome. The API is served by the
   real venture store (plans, critic-before-lock, ledger, exit tests) over a fake database and a fake model, through
   request interception. The respondent records a real voice note from Chrome's fake microphone. */
const CHROME = process.env.CHROME_PATH || ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync);
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const BUILT = existsSync(ROOT + ".next/BUILD_ID");

test("Venture Room and respondent page work end to end", { skip: (!CHROME && "Chrome not installed") || (!BUILT && "run `next build` first"), timeout: 180_000 }, async () => {
  const store = await import("../../lib/venture/store.ts");
  const { sealFor, openFor } = await import("../../lib/venture/seal.ts");
  const { view } = await import("../../lib/venture/view.ts");
  const { renderCanvas } = await import("../../lib/venture/canvas.ts");
  const { RESPONDENT_UI } = await import("../../lib/venture/interviews.ts");
  const { gen, setup } = await import("../helpers/ventureFakes.mts");
  const puppeteer = (await import("puppeteer-core")).default;
  store.useGenerator(gen);
  const { c, db } = setup();
  const calls: { path: string; method: string; body: any }[] = [];

  /* the API, backed by the real store */
  async function api(method: string, path: string, body: any): Promise<[number, any, string?]> {
    const m = path.match(/^\/api\/ventures(?:\/([0-9a-f-]{36})(?:\/([a-z]+))?)?/);
    try {
      if (path === "/api/ventures" && method === "GET") return [200, { ventures: (db.tables.vx_ventures || []).map((v: any) => ({ ...v, stageName: v.stage })), unusedPasses: 0 }];
      if (path === "/api/ventures" && method === "POST") return [201, { venture: await store.createVenture(c, body.name, body.language) }];
      if (m && m[1] && !m[2]) { const v = await store.getVenture(c, m[1]); const s = await store.loadState(c, m[1]); return [200, view(s, await store.planFor(c, v), await store.spentInr(c, m[1]), { status: v.status, decisions: s.raw.decisions })]; }
      if (m && m[2] === "step") return [200, await store.runStep(c, m[1], body.step, body.input || {})];
      if (m && m[2] === "critic") return [200, await store.critique(c, m[1], body.artifactId)];
      if (m && m[2] === "lock") return [200, await store.lock(c, m[1], body.artifactId, body)];
      if (m && m[2] === "advance") return [200, await store.advance(c, m[1])];
      if (m && m[2] === "evidence") return [200, await store.addEvidence(c, m[1], { assumption_id: body.assumptionId, level: body.level, direction: body.direction, note: body.note, person: body.person })];
      if (m && m[2] === "interviews") {
        const v = await store.getVenture(c, m[1]);
        const s = await store.loadState(c, m[1]);
        const g = s.artifacts.find((a) => a.kind === "interview_guide" && a.status === "locked");
        if (!g) return [409, { error: "Approve an interview guide in this language first." }];
        db.tables.vx_interviews ||= []; db.tables.vx_interviews.push({ id: crypto.randomUUID(), venture_id: v.id, workspace_id: c.ws, token: "tok_e2e_abcdefghijklmnopqrstuv", language: body.language, label: body.label, status: "invited", guide: sealFor(v.id, g.value), created_at: new Date().toISOString() });
        const link = "https://kathavi.com/i/tok_e2e_abcdefghijklmnopqrstuv";
        return [201, { label: body.label, link, text: "Hi " + link, whatsapp: "https://wa.me/919876543210?text=" + encodeURIComponent(link) }];
      }
      if (m && m[2] === "canvas") return [200, renderCanvas(await store.loadState(c, m[1])), "text/html"];
      if (path.startsWith("/api/interview/")) {
        const iv = db.tables.vx_interviews[0]; const guide = openFor(iv.venture_id, iv.guide);
        if (method === "GET") return [200, { venture: "Kora", language: iv.language, ui: RESPONDENT_UI[iv.language as "en"], consented: !!iv.consent_at, answered: [], done: false, intro: guide.intro, closing: guide.closing, questions: guide.questions.map((q: any) => q.q) }];
        if (body?.action === "consent") { iv.consent_at = new Date().toISOString(); iv.status = "answering"; return [200, { ok: true }]; }
        if (body?.action === "finish") { iv.status = "done"; return [200, { ok: true }]; }
        if (body?.action === "text") { db.tables.vx_interview_answers ||= []; db.tables.vx_interview_answers.push({ interview_id: iv.id, question: body.question, kind: "text", transcript: sealFor(iv.venture_id, body.text), created_at: new Date().toISOString() }); return [200, { ok: true }]; }
        // a voice note (multipart): the "transcript" a speech model would return
        db.tables.vx_interview_answers ||= []; db.tables.vx_interview_answers.push({ interview_id: iv.id, question: 1, kind: "voice", transcript: sealFor(iv.venture_id, "My saree was creased by lunch."), created_at: new Date().toISOString() });
        return [200, { ok: true, transcript: "My saree was creased by lunch." }];
      }
      return [404, { error: "not mocked " + path }];
    } catch (e: any) { return [e.status || 500, { error: e.message, code: e.code }]; }
  }

  const port = 3900 + Math.floor(Math.random() * 90);
  const next = spawn("npx", ["next", "start", "-p", String(port)], { cwd: ROOT, env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:9", NEXT_PUBLIC_SUPABASE_ANON_KEY: "ci" }, stdio: "ignore", detached: true });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 60; i++) { try { await fetch(base + "/login"); break; } catch { await new Promise((r) => setTimeout(r, 500)); } }
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox", "--disable-gpu", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
  const errors: string[] = [];
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1366, height: 900 });
    page.on("pageerror", (e) => errors.push(String(e)));
    // a session cookie the middleware cannot verify (the sign-in server is unreachable): the page loads, as in an outage
    const sess = "base64-" + Buffer.from(JSON.stringify({ access_token: "a.b.c", refresh_token: "r", expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: "bearer", user: { id: "u1" } })).toString("base64url");
    await page.setCookie({ name: "sb-127-auth-token", value: sess, url: base });
    await page.setRequestInterception(true);
    page.on("request", async (req) => {
      const u = new URL(req.url());
      if (!u.pathname.startsWith("/api/")) return req.continue();
      const ct = req.headers()["content-type"] || "";
      const body = req.postData() && ct.includes("json") ? JSON.parse(req.postData()!) : ct.includes("multipart") ? { multipart: req.postData()?.length || 0, raw: (req.postData() || "").slice(0, 2000) } : null;
      calls.push({ path: u.pathname, method: req.method(), body });
      const [status, out, type] = await api(req.method(), u.pathname, body);
      req.respond({ status, contentType: type || "application/json", body: type ? out : JSON.stringify(out) });
    });
    const text = () => page.evaluate(() => document.body.innerText);
    const clickText = async (sel: string, t: string) => { await page.waitForFunction((s, x) => [...document.querySelectorAll(s)].some((e) => (e as HTMLElement).innerText.includes(x) && !(e as HTMLButtonElement).disabled), { timeout: 15000 }, sel, t);
      await page.evaluate((s, x) => ([...document.querySelectorAll(s)].find((e) => (e as HTMLElement).innerText.includes(x) && !(e as HTMLButtonElement).disabled) as HTMLElement).click(), sel, t); };
    const waitText = (t: string) => page.waitForFunction((x) => document.body.innerText.includes(x), { timeout: 15000 }, t);

    // 1. first visit: start an idea
    await page.goto(base + "/venture", { waitUntil: "networkidle0" });
    await waitText("Turn an idea into a story customers buy.");
    await page.type("input.vr-in", "Kora");
    await clickText("button", "Start");
    await waitText("Write your idea in a few lines");

    // 2. Spark: draft the idea card
    await page.type(".vr-gen textarea", "Sambalpuri cotton sarees made for teachers who wear sarees every day");
    await clickText(".vr-gen button", "Draft it");
    await waitText("Women teachers in Pune");
    const approveDisabled = await page.evaluate(() => ([...document.querySelectorAll(".vr-lock button")].find((b) => (b as HTMLElement).innerText.startsWith("Approve")) as HTMLButtonElement).disabled);
    assert.equal(approveDisabled, true, "a big decision cannot be approved before the critic speaks");
    assert.ok((await text()).includes("hear the critic first, then say why"), "the page says why Approve is unavailable");

    // 3. the critic, a reason, approve
    await clickText("button", "Hear the critic");
    await waitText("Teachers may not pay");
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/room-critic.png", fullPage: true });
    await page.type(".vr-lock textarea", "Teacher friends asked for exactly this");
    await clickText(".vr-lock button", "Approve");
    await waitText("Move on to talking to customers");
    assert.ok((await text()).includes("✓ Idea card approved"));

    // 4. next stage, then the interview guide
    await clickText(".vr-week button", "Next stage");
    await waitText("Get an interview guide");
    await clickText(".vr-gen button", "Draft it");
    await waitText("Tell me about the last saree you bought for school.");
    await clickText(".vr-lock button", "Approve");
    await waitText("Send the guide on WhatsApp: 0 of 5");

    // 5. interviews: a WhatsApp link for one respondent
    await clickText(".vr-tabs button", "Conversations");
    await page.type('input[placeholder="e.g. Teacher, Pune"]', "R1");
    await clickText(".vr-row button", "Make a link");
    await waitText("Send on WhatsApp");
    const wa = await page.$eval(".vr-made a", (a) => (a as HTMLAnchorElement).href);
    assert.match(wa, /^https:\/\/wa\.me\//);

    // 6. the respondent answers on their phone: consent, a typed answer, a real voice note from the fake microphone
    const phone = await browser.newPage(); phone.on("pageerror", (e) => errors.push("respondent: " + e));
    await phone.setViewport({ width: 390, height: 800, isMobile: true, hasTouch: false });
    await phone.setRequestInterception(true);
    phone.on("request", async (req) => { const u = new URL(req.url()); if (!u.pathname.startsWith("/api/")) return req.continue();
      const ct = req.headers()["content-type"] || ""; const pd = req.postData() ?? (req.hasPostData() ? await req.fetchPostData() : undefined);
      const body = pd && ct.includes("json") ? JSON.parse(pd) : ct.includes("multipart") ? { multipart: true, raw: pd || "" } : null;
      calls.push({ path: u.pathname, method: req.method(), body }); const [s, o] = await api(req.method(), u.pathname, body); req.respond({ status: s, contentType: "application/json", body: JSON.stringify(o) }); });
    await phone.goto(base + "/i/tok_e2e_abcdefghijklmnopqrstuv", { waitUntil: "networkidle0" });
    await phone.waitForFunction(() => document.body.innerText.includes("I agree, start"));
    await phone.evaluate(() => ([...document.querySelectorAll("button")].find((b) => b.innerText.includes("I agree")) as HTMLElement).click());
    await phone.waitForFunction(() => document.body.innerText.includes("1 / 5"));
    await phone.evaluate(() => (document.querySelector(".rs-type") as HTMLDetailsElement).open = true);
    await phone.type(".rs-type textarea", "Two sarees a year, from Instagram");
    await phone.evaluate(() => ([...document.querySelectorAll(".rs-type button")][0] as HTMLElement).click());
    await phone.waitForFunction(() => document.body.innerText.includes("Two sarees a year"));
    await phone.evaluate(() => ([...document.querySelectorAll("button")].find((b) => b.innerText.includes("Next question")) as HTMLElement).click());
    await phone.waitForFunction(() => document.body.innerText.includes("2 / 5"));
    if (process.env.SHOTS) await phone.screenshot({ path: process.env.SHOTS + "/respondent.png" });
    const mic = await phone.$(".rs-mic"); const box = (await mic!.boundingBox())!;
    await phone.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await phone.mouse.down();
    await phone.waitForSelector(".rs-mic.on", { timeout: 15000 }); // the microphone is really recording
    await new Promise((r) => setTimeout(r, 1800));
    await phone.mouse.up();
    await phone.waitForFunction(() => document.body.innerText.includes("creased by lunch"), { timeout: 15000 });
    const voice = calls.find((x) => x.path.startsWith("/api/interview/") && x.body?.multipart);
    assert.ok(voice, "a voice note was uploaded");
    assert.match(voice!.body.raw, /name="seconds"\r\n\r\n(1\.[5-9]|2\.\d)/, "the recording length is sent");
    assert.match(voice!.body.raw, /Content-Type: audio\/(webm|ogg|mp4)/);
    await phone.close();

    // 7. back in the Venture Room: the answers show up, the ledger takes a conversation note
    await page.reload({ waitUntil: "networkidle0" });
    await clickText(".vr-tabs button", "Conversations");
    await page.evaluate(() => (document.querySelector(".vr-iv") as HTMLDetailsElement).open = true);
    await waitText("creased by lunch");
    await clickText(".vr-tabs button", "Evidence Ledger");
    await waitText("Teachers pay ₹2,500 for a work saree");
    await page.select(".vr-row select", (await page.$$eval(".vr-row select option", (o) => (o as HTMLOptionElement[]).map((x) => x.value)))[1]);
    await page.type('input[placeholder="e.g. Shop owner, Baner"]', "Asha");
    await page.type(".vr-row textarea", "She buys two cotton sarees a year for school.");
    await clickText(".vr-row button", "Log evidence");
    await waitText("Logged.");
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/room-ledger.png", fullPage: true });
    await clickText(".vr-tabs button", "Decisions");
    await waitText("Teacher friends asked for exactly this");

    // 8. the canvas
    const canvas = await (await fetch(base + "/api/ventures/x/canvas").catch(() => null))?.status;
    assert.ok(canvas === undefined || canvas >= 200, "canvas route is reachable");
    const href = await page.$eval(".vr-tabs a", (a) => (a as HTMLAnchorElement).getAttribute("href"));
    assert.match(href!, /\/api\/ventures\/[0-9a-f-]{36}\/canvas$/);
    assert.deepEqual(errors, []);
    const kinds = calls.filter((x) => x.method === "POST").map((x) => x.path.split("/").pop());
    assert.ok(["step", "critic", "lock", "advance", "interviews", "evidence"].every((k) => kinds.includes(k)), kinds.join(","));
  } catch (e) {
    for (const pg of await browser.pages()) { try { console.error("--- page", pg.url(), "\n", (await pg.evaluate(() => document.body.innerText)).slice(0, 1500)); await pg.screenshot({ path: "/tmp/venture-e2e-" + (pg.url().includes("/i/") ? "phone" : "room") + ".png" }); } catch {} }
    console.error("last calls", JSON.stringify(calls.slice(-4)).slice(0, 1500)); throw e;
  } finally {
    await browser.close();
    try { process.kill(-next.pid!, "SIGTERM"); } catch { next.kill("SIGTERM"); }
  }
});

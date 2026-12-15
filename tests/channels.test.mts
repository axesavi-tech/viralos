import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
process.env.KATHAVI_TEST = "1"; process.env.SHOPIFY_API_KEY = "kathavi-key"; process.env.SHOPIFY_API_SECRET = "shpss_test"; process.env.VX_SERVER_SECRET = "srv";
const W = await import("../lib/whatsapp.ts");
const S = await import("../lib/shopifyApp.ts");

/* ---------- WhatsApp ---------- */

test("Status: 9:16, up to 90 seconds", () => {
  assert.deepEqual(W.checkStatus({ kind: "image", width: 1080, height: 1920 }), []);
  assert.deepEqual(W.checkStatus({ kind: "video", width: 720, height: 1280, durationSec: 90 }), []);
  assert.match(W.checkStatus({ kind: "video", width: 720, height: 1280, durationSec: 95 })[0], /90 seconds/);
  assert.match(W.checkStatus({ kind: "image", width: 1080, height: 1350 })[0], /9:16/);
});

test("Status: a long reel splits at scene boundaries into parts of 90 s or less", () => {
  assert.deepEqual(W.statusParts([30, 30, 30, 20, 10]), [{ from: 0, to: 90 }, { from: 90, to: 120 }]);
  assert.deepEqual(W.statusParts([12, 8]), [{ from: 0, to: 20 }]);
  assert.throws(() => W.statusParts([100]));
});

test("WhatsApp numbers: Indian mobiles in any common spelling; landlines and junk refused", () => {
  for (const n of ["+91 98765 43210", "9876543210", "09876543210", "0091-98765-43210", "919876543210"]) assert.equal(W.waNumber(n), "919876543210", n);
  assert.equal(W.waNumber("+44 7700 900123"), "447700900123");
  assert.throws(() => W.waNumber("+91 44 2345 6789"), /Indian mobile/);
  assert.throws(() => W.waNumber("12345"));
  assert.equal(W.clickToChat("9876543210", "Hi! I'd like the Kalinga Rani saree (₹18,500)"), "https://wa.me/919876543210?text=Hi!%20I'd%20like%20the%20Kalinga%20Rani%20saree%20(%E2%82%B918%2C500)");
});

test("catalogue items: Meta's fields and price format; incomplete products are reported, not sent", () => {
  const ok = W.toCatalogItem({ sku: "IR-01", name: "Kalinga Rani ikat saree", price: "₹18,500", status: "In stock", facts: "Cotton,  double ikat", image: "https://cdn.shopify.com/a.jpg", url: "https://iraaya.com/products/kalinga-rani", collection: "Sarees" }, "Iraaya");
  assert.equal(ok.problem, null);
  assert.deepEqual(ok.item, { id: "IR-01", title: "Kalinga Rani ikat saree", description: "Cotton, double ikat", availability: "in stock", condition: "new", price: "18500.00 INR", link: "https://iraaya.com/products/kalinga-rani", image_link: "https://cdn.shopify.com/a.jpg", brand: "Iraaya", product_type: "Sarees" });
  assert.equal(W.toCatalogItem({ sku: "IR-02", name: "Stole", price: "2100", status: "Out of stock", image: "https://x/a.jpg", url: "https://x/p" }, "Iraaya").item!.availability, "out of stock");
  assert.match(W.toCatalogItem({ sku: "IR-03", name: "Stole", price: "", image: "https://x/a.jpg", url: "https://x/p" }, "B").problem!, /price/);
  assert.match(W.toCatalogItem({ sku: "IR-04", name: "Stole", price: "10", image: "http://x/a.jpg", url: "https://x/p" }, "B").problem!, /https image/);
});

test("catalogue sync: batches of 500 as UPDATE upserts, per-item errors collected", async () => {
  const calls: any[] = [];
  const post = async (path: string, p: Record<string, string>) => { calls.push({ path, p, req: JSON.parse(p.requests) }); return { handles: ["h" + calls.length], validation_status: calls.length === 2 ? [{ retailer_id: "S-600", errors: [{ message: "Invalid image" }] }] : [] }; };
  const items = Array.from({ length: 1100 }, (_, i) => W.toCatalogItem({ sku: "S-" + i, name: "P" + i, price: "100", image: "https://x/a.jpg", url: "https://x/p" }, "B").item!);
  const r = await W.syncCatalog(post, "1234567890", items);
  assert.equal(calls.length, 3); assert.deepEqual(calls.map((c) => c.req.length), [500, 500, 100]);
  assert.equal(calls[0].path, "1234567890/items_batch"); assert.equal(calls[0].p.item_type, "PRODUCT_ITEM"); assert.equal(calls[0].p.allow_upsert, "true");
  assert.equal(calls[0].req[0].method, "UPDATE"); assert.equal(calls[0].req[0].data.id, "S-0");
  assert.deepEqual(r.errors, [{ id: "S-600", message: "Invalid image" }]); assert.equal(r.sent, 1100);
  await assert.rejects(() => W.syncCatalog(post, "act_123", items), /catalogue ID/);
});

test("catalogue CSV escapes commas, quotes and line breaks", () => {
  const it = W.toCatalogItem({ sku: "A,1", name: 'The "Rani"', price: "5", facts: "line one", image: "https://x/a.jpg", url: "https://x/p" }, "B").item!;
  const csv = W.catalogCsv([it]).split("\n");
  assert.equal(csv[0], "id,title,description,availability,condition,price,link,image_link,brand,product_type");
  assert.equal(csv[1], '"A,1","The ""Rani""",line one,in stock,new,5.00 INR,https://x/p,https://x/a.jpg,B,');
});

/* ---------- Shopify app ---------- */

const signQuery = (o: Record<string, string>, secret = "shpss_test") => {
  const msg = Object.keys(o).sort().map((k) => `${k}=${o[k]}`).join("&");
  return new URLSearchParams({ ...o, hmac: createHmac("sha256", secret).update(msg).digest("hex") });
};

test("Shopify OAuth/launch HMAC: valid, tampered and wrong-secret requests", () => {
  const q = signQuery({ shop: "iraaya.myshopify.com", timestamp: "1767225600", host: "aXJhYXlh" });
  assert.ok(S.verifyQueryHmac(q, "shpss_test"));
  const t = new URLSearchParams(q); t.set("shop", "evil.myshopify.com"); assert.ok(!S.verifyQueryHmac(t, "shpss_test"));
  assert.ok(!S.verifyQueryHmac(q, "other")); assert.ok(!S.verifyQueryHmac(new URLSearchParams({ shop: "x" }), "shpss_test"));
});

test("Shopify webhook HMAC is checked on the raw body", () => {
  const body = '{"shop_id":954889,"shop_domain":"iraaya.myshopify.com"}';
  const h = createHmac("sha256", "shpss_test").update(body).digest("base64");
  assert.ok(S.verifyWebhookHmac(body, h, "shpss_test"));
  assert.ok(!S.verifyWebhookHmac(body.replace("954889", "1"), h, "shpss_test"));
  assert.ok(!S.verifyWebhookHmac(body, null, "shpss_test"));
});

test("authorize URL asks for product scopes only", () => {
  const u = new URL(S.authorizeUrl("iraaya.myshopify.com", "st", "https://kathavi.com/api/shopify/callback"));
  assert.equal(u.host, "iraaya.myshopify.com"); assert.equal(u.searchParams.get("scope"), "read_products,write_products"); assert.equal(u.searchParams.get("client_id"), "kathavi-key");
  assert.throws(() => S.authorizeUrl("evil.com", "st", "x"));
});

test("billing: plan variables, trial, test flag, and names that map back to workspace tiers", () => {
  const v = S.subscriptionVariables("growth", "https://kathavi.com/studio/index.html#account", true);
  assert.equal(v.name, "Kathavi Growth"); assert.equal(v.test, true); assert.equal(v.trialDays, 14);
  assert.deepEqual(v.lineItems[0].plan.appRecurringPricingDetails, { price: { amount: 79, currencyCode: "USD" }, interval: "EVERY_30_DAYS" });
  assert.equal(S.tierForName("Kathavi Scale"), "professional"); assert.equal(S.tierForName("Something else"), null);
  assert.throws(() => S.subscriptionVariables("platinum" as any, "x", false));
});

test("webhook routing", () => {
  assert.deepEqual(S.webhookAction("app/uninstalled", "iraaya.myshopify.com"), { kind: "uninstalled", shop: "iraaya.myshopify.com" });
  assert.equal(S.webhookAction("shop/redact", "iraaya.myshopify.com").kind, "redact_shop");
  assert.equal(S.webhookAction("customers/redact", "iraaya.myshopify.com").kind, "customer_request");
  assert.equal(S.webhookAction("app_subscriptions/update", "iraaya.myshopify.com").kind, "subscription");
  assert.equal(S.webhookAction("app/uninstalled", "evil.com").kind, "ignore");
});

test("webhook endpoint: 401 for a bad signature, the right database call for each topic", async () => {
  const calls: any[] = [];
  const { POST } = await import("../app/api/shopify/webhooks/route.ts");
  const fake = () => ({ rpc: async (name: string, args: any) => { calls.push({ name, args }); return { error: null }; } });
  (globalThis as any).__kathaviAnon = fake;
  const send = (topic: string, body: string, good = true) => POST(new Request("https://kathavi.com/api/shopify/webhooks", { method: "POST", body,
    headers: { "content-type": "application/json", "x-shopify-topic": topic, "x-shopify-shop-domain": "iraaya.myshopify.com", "x-shopify-hmac-sha256": good ? createHmac("sha256", "shpss_test").update(body).digest("base64") : "AAAA" } }));
  assert.equal((await send("shop/redact", "{}", false)).status, 401);
  assert.equal((await send("customers/data_request", '{"customer":{"id":1}}')).status, 200);
  assert.equal((await send("app/uninstalled", "{}")).status, 200);
  assert.equal((await send("app_subscriptions/update", JSON.stringify({ app_subscription: { name: "Kathavi Growth", status: "ACTIVE", admin_graphql_api_id: "gid://shopify/AppSubscription/9" } }))).status, 200);
  assert.equal((await send("app_subscriptions/update", JSON.stringify({ app_subscription: { name: "Kathavi Growth", status: "CANCELLED" } }))).status, 200);
  assert.equal((await send("shop/redact", "{}")).status, 200);
  delete (globalThis as any).__kathaviAnon;
  assert.deepEqual(calls.map((c) => c.name), ["vx_shopify_uninstall", "vx_shopify_set_plan", "vx_shopify_set_plan", "vx_shopify_redact"]);
  assert.equal(calls[1].args.p_plan, "growth"); assert.equal(calls[2].args.p_plan, null);
  assert.ok(calls.every((c) => c.args.p_secret === "srv" && c.args.p_shop === "iraaya.myshopify.com"));
});

test("OAuth callback: forged request, another shop's state, missing scopes, then a real install", async () => {
  process.env.VX_ENCRYPTION_KEY = "b".repeat(64); process.env.NEXT_PUBLIC_SITE_URL = "https://kathavi.com";
  const { signState, readState, open } = await import("../lib/crypto.ts");
  const { GET } = await import("../app/api/shopify/callback/route.ts");
  const calls: any[] = []; let scope = "read_products,write_products";
  (globalThis as any).__kathaviAnon = () => ({ rpc: async (name: string, args: any) => { calls.push({ name, args }); return { error: null }; } });
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: any, init: any) => { calls.push({ fetch: String(url), body: JSON.parse(init.body) }); return new Response(JSON.stringify({ access_token: "shpua_abc123", scope }), { status: 200 }); }) as any;
  const cb = (o: Record<string, string>, secret = "shpss_test") => GET(new Request("https://kathavi.com/api/shopify/callback?" + signQuery(o, secret)));
  try {
    const state = signState({ shop: "iraaya.myshopify.com", n: "1" });
    assert.equal((await cb({ shop: "iraaya.myshopify.com", code: "c", state, timestamp: "1" }, "forged")).status, 401);
    assert.equal((await cb({ shop: "evil.myshopify.com", code: "c", state, timestamp: "1" })).status, 401, "state was issued for another shop");
    scope = "read_products";
    assert.equal((await cb({ shop: "iraaya.myshopify.com", code: "c", state, timestamp: "1" })).status, 403);
    scope = "read_products,write_products";
    const ok = await cb({ shop: "iraaya.myshopify.com", code: "the-code", state, timestamp: "1" });
    assert.equal(ok.status, 307);
    const loc = new URL(ok.headers.get("location")!);
    assert.equal(loc.origin + loc.pathname, "https://kathavi.com/studio/index.html");
    const link = readState(decodeURIComponent(loc.hash.replace("#shopify-link=", "")));
    assert.equal(link.shop, "iraaya.myshopify.com"); assert.equal(link.link, 1);
    const ex = calls.filter((c) => c.fetch).at(-1); assert.equal(ex.fetch, "https://iraaya.myshopify.com/admin/oauth/access_token"); assert.equal(ex.body.code, "the-code");
    const save = calls.find((c) => c.name === "vx_shopify_install");
    assert.equal(save.args.p_secret, "srv"); assert.ok(!save.args.p_token.includes("shpua_abc123"), "token is sealed before it leaves the server");
    assert.deepEqual(JSON.parse(open(save.args.p_token)), { shop: "iraaya.myshopify.com", token: "shpua_abc123" });
  } finally { globalThis.fetch = realFetch; delete (globalThis as any).__kathaviAnon; }
});

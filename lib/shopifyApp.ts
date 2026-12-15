/* Kathavi as a public Shopify app (Release 2): OAuth install, HMAC checks, compliance webhooks, Shopify billing.
   Pure and testable; routes in app/api/shopify/ do the I/O. */
import { createHmac, timingSafeEqual } from "node:crypto";

export const SCOPES = ["read_products", "write_products"] as const; // catalogue import and approved SEO copy back; no customer data
export const API_VERSION = () => process.env.SHOPIFY_API_VERSION || "2025-10";

const eq = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

export function validShop(s: string) { return /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(String(s || "")); }

/** OAuth and app-launch requests: hex HMAC-SHA256 over the other query parameters, sorted, as k=v joined by &. */
export function verifyQueryHmac(params: URLSearchParams, secret: string) {
  const hmac = params.get("hmac") || "";
  if (!secret || !/^[0-9a-f]{64}$/.test(hmac)) return false;
  const msg = [...params.entries()].filter(([k]) => k !== "hmac" && k !== "signature").sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join("&");
  return eq(createHmac("sha256", secret).update(msg).digest("hex"), hmac);
}

/** Webhooks: base64 HMAC-SHA256 of the raw body in X-Shopify-Hmac-Sha256. */
export function verifyWebhookHmac(rawBody: string | Buffer, header: string | null, secret: string) {
  if (!secret || !header) return false;
  return eq(createHmac("sha256", secret).update(rawBody).digest("base64"), header);
}

export function authorizeUrl(shop: string, state: string, redirectUri: string) {
  if (!validShop(shop)) throw new Error("Invalid shop");
  const q = new URLSearchParams({ client_id: process.env.SHOPIFY_API_KEY || "", scope: SCOPES.join(","), redirect_uri: redirectUri, state });
  return `https://${shop}/admin/oauth/authorize?${q}`;
}

/** Plans billed through Shopify (USD, 30-day). Prices follow Kathavi's global pricing; a 14-day trial on every plan. */
export const PLANS = {
  starter: { name: "Kathavi Starter", usd: 29, tier: "creator" },
  growth: { name: "Kathavi Growth", usd: 79, tier: "growth" },
  scale: { name: "Kathavi Scale", usd: 199, tier: "professional" },
  agency: { name: "Kathavi Agency", usd: 499, tier: "agency" },
} as const; // tier = the workspace plan in vx_settings.plans (monthly credits come from there)
/** The workspace tier for a subscription Shopify reports by name, or null when it is not one of ours. */
export const tierForName = (name: string) => (Object.values(PLANS).find((p) => p.name === name)?.tier ?? null);
export type PlanId = keyof typeof PLANS;
export const TRIAL_DAYS = 14;

export function subscriptionVariables(plan: PlanId, returnUrl: string, test: boolean) {
  const p = PLANS[plan]; if (!p) throw new Error("Unknown plan");
  return { name: p.name, returnUrl, test, trialDays: TRIAL_DAYS, lineItems: [{ plan: { appRecurringPricingDetails: { price: { amount: p.usd, currencyCode: "USD" }, interval: "EVERY_30_DAYS" } } }] };
}
export const SUBSCRIPTION_MUTATION = `mutation AppSubscriptionCreate($name: String!, $lineItems: [AppSubscriptionLineItemInput!]!, $returnUrl: URL!, $test: Boolean, $trialDays: Int) {
  appSubscriptionCreate(name: $name, returnUrl: $returnUrl, lineItems: $lineItems, test: $test, trialDays: $trialDays) { userErrors { field message } confirmationUrl appSubscription { id status } } }`;

export const COMPLIANCE_TOPICS = ["customers/data_request", "customers/redact", "shop/redact"] as const;
export type WebhookAction = { kind: "uninstalled" | "redact_shop" | "customer_request" | "ignore"; shop: string };
/** What a webhook asks Kathavi to do. Kathavi stores no Shopify customer data, so customer requests have nothing to erase or export. */
export function webhookAction(topic: string | null, shop: string | null): WebhookAction | { kind: "subscription"; shop: string } {
  const s = String(shop || "");
  if (!validShop(s)) return { kind: "ignore", shop: s };
  if (topic === "app/uninstalled") return { kind: "uninstalled", shop: s };
  if (topic === "shop/redact") return { kind: "redact_shop", shop: s };
  if (topic === "customers/redact" || topic === "customers/data_request") return { kind: "customer_request", shop: s };
  if (topic === "app_subscriptions/update") return { kind: "subscription", shop: s };
  return { kind: "ignore", shop: s };
}

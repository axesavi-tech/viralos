import { ctx, route, json, requireManage, HttpError } from "@/lib/ctx";
import { getConn } from "@/lib/conn";
import { gql } from "@/lib/shopify";
import { PLANS, SUBSCRIPTION_MUTATION, subscriptionVariables, type PlanId } from "@/lib/shopifyApp";
import { logEvent } from "@/lib/fidelity/server";
export const dynamic = "force-dynamic";

/** Stores that installed Kathavi from the Shopify App Store pay through Shopify ({plan}); returns Shopify's approval page. */
export const POST = route(async (req: Request) => {
  const c = await ctx(req); requireManage(c);
  const { plan } = await req.json();
  if (!(plan in PLANS)) throw new HttpError(400, "Choose a plan.");
  const { data, meta } = await getConn<{ shop: string; token: string }>(c, "shopify");
  if (meta?.via !== "app") throw new HttpError(409, "This store is connected with a private token. Install Kathavi from the Shopify App Store to pay through Shopify, or pay in Settings → Billing.");
  const origin = process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin;
  const d = await gql(data.shop, data.token, SUBSCRIPTION_MUTATION, subscriptionVariables(plan as PlanId, `${origin}/studio/index.html#account`, process.env.SHOPIFY_BILLING_TEST === "1"));
  const out = d.appSubscriptionCreate;
  if (out.userErrors?.length) throw new HttpError(400, "Shopify: " + out.userErrors.map((e: any) => e.message).join("; "));
  await logEvent(c, "checkout_started", { gateway: "shopify", plan });
  return json({ confirmationUrl: out.confirmationUrl });
});

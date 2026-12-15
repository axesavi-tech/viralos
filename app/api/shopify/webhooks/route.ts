import { NextResponse } from "next/server";
import { supabaseAnon } from "@/lib/supabase/server";
import { verifyWebhookHmac, webhookAction, tierForName } from "@/lib/shopifyApp";
export const dynamic = "force-dynamic";

/* One endpoint for the app's webhooks (shopify.app.toml): app/uninstalled, app_subscriptions/update and the mandatory
   compliance topics. An invalid signature gets 401, as Shopify's review requires. */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifyWebhookHmac(raw, req.headers.get("x-shopify-hmac-sha256"), process.env.SHOPIFY_API_SECRET || "")) return new NextResponse("Unauthorized", { status: 401 });
  const a = webhookAction(req.headers.get("x-shopify-topic"), req.headers.get("x-shopify-shop-domain"));
  const sb = supabaseAnon(), secret = process.env.VX_SERVER_SECRET;
  let r: { error: any } = { error: null };
  if (a.kind === "uninstalled") r = await sb.rpc("vx_shopify_uninstall", { p_secret: secret, p_shop: a.shop });
  else if (a.kind === "redact_shop") r = await sb.rpc("vx_shopify_redact", { p_secret: secret, p_shop: a.shop });
  else if (a.kind === "subscription") {
    const s = JSON.parse(raw || "{}").app_subscription || {};
    const active = s.status === "ACTIVE";
    r = await sb.rpc("vx_shopify_set_plan", { p_secret: secret, p_shop: a.shop, p_plan: active ? tierForName(String(s.name || "")) : null, p_subscription: active ? String(s.admin_graphql_api_id || "") : null });
  }
  // customers/data_request and customers/redact: Kathavi asks for product scopes only and stores no customer data.
  if (r.error) { console.error("[shopify webhook]", a.kind, r.error.message); return new NextResponse("Error", { status: 500 }); } // Shopify retries
  return NextResponse.json({ ok: true });
}

import { NextResponse } from "next/server";
import { readState, seal, signState } from "@/lib/crypto";
import { supabaseAnon } from "@/lib/supabase/server";
import { validShop, verifyQueryHmac, SCOPES } from "@/lib/shopifyApp";
export const dynamic = "force-dynamic";

/** OAuth redirect: checks Shopify's signature and our state, swaps the code for an offline token, saves the install
 *  (sealed), then sends the merchant to Kathavi to sign in and link the store to their workspace. */
export async function GET(req: Request) {
  const u = new URL(req.url), q = u.searchParams, shop = q.get("shop") || "", origin = process.env.NEXT_PUBLIC_SITE_URL || u.origin;
  const bad = (m: string) => new NextResponse(m, { status: 401 });
  if (!validShop(shop) || !verifyQueryHmac(q, process.env.SHOPIFY_API_SECRET || "")) return bad("This link did not come from Shopify.");
  try { if (readState(q.get("state") || "").shop !== shop) return bad("This install link is for another store."); } catch { return bad("This install link expired. Install again from Shopify."); }
  const r = await fetch(`https://${shop}/admin/oauth/access_token`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ client_id: process.env.SHOPIFY_API_KEY, client_secret: process.env.SHOPIFY_API_SECRET, code: q.get("code") }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) return new NextResponse("Shopify did not grant access. Try installing again.", { status: 502 });
  const granted = String(j.scope || "").split(",");
  if (!SCOPES.every((s) => granted.includes(s))) return new NextResponse("Kathavi needs permission to read and update products.", { status: 403 });
  const save = await supabaseAnon().rpc("vx_shopify_install", { p_secret: process.env.VX_SERVER_SECRET, p_shop: shop, p_token: seal(JSON.stringify({ shop, token: j.access_token })), p_scopes: j.scope });
  if (save.error) return new NextResponse("Could not save the install. Try again in a minute.", { status: 500 });
  return NextResponse.redirect(`${origin}/studio/index.html#shopify-link=${encodeURIComponent(signState({ shop, link: 1 }))}`);
}

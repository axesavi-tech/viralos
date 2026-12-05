import { NextResponse } from "next/server";
import { signState } from "@/lib/crypto";
import { authorizeUrl, validShop, verifyQueryHmac } from "@/lib/shopifyApp";
export const dynamic = "force-dynamic";

/** App URL in the Partner Dashboard. Shopify opens it with ?shop=&hmac=&timestamp= when a merchant installs or opens Kathavi. */
export async function GET(req: Request) {
  const u = new URL(req.url), q = u.searchParams, shop = q.get("shop") || "";
  if (!validShop(shop) || !verifyQueryHmac(q, process.env.SHOPIFY_API_SECRET || "")) return new NextResponse("This link did not come from Shopify.", { status: 401 });
  const origin = process.env.NEXT_PUBLIC_SITE_URL || u.origin;
  return NextResponse.redirect(authorizeUrl(shop, signState({ shop, n: crypto.randomUUID() }), `${origin}/api/shopify/callback`));
}

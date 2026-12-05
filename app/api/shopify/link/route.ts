import { ctx, route, json, HttpError } from "@/lib/ctx";
import { open, readState, seal } from "@/lib/crypto";
import { supabaseAnon } from "@/lib/supabase/server";
import { shopInfo } from "@/lib/shopify";
import { logEvent } from "@/lib/fidelity/server";
export const dynamic = "force-dynamic";

/** After a Shopify install: the signed-in owner links the store to their workspace ({link} from the install redirect). */
export const POST = route(async (req: Request) => {
  const c = await ctx(req);
  if (!["owner", "admin", "brand_manager"].includes(c.role)) throw new HttpError(403, "Ask an owner or brand manager to link the store.", "forbidden");
  let shop = "";
  try { const st = readState(String((await req.json()).link || "")); if (!st.link) throw 0; shop = st.shop; } catch { throw new HttpError(400, "This link expired. Open Kathavi from your Shopify admin again."); }
  const r = await supabaseAnon().rpc("vx_shopify_link", { p_secret: process.env.VX_SERVER_SECRET, p_shop: shop, ws: c.ws, uid: c.user.id });
  if (r.error) throw new HttpError(r.error.message.includes("not_installed") ? 404 : 403, r.error.message.includes("not_installed") ? "Kathavi is not installed on that store, or it is linked to another workspace." : "You cannot link this store.");
  const secret = JSON.parse(open(r.data as string)) as { shop: string; token: string };
  const info = await shopInfo(shop, secret.token); // the OAuth token works before it is saved (OAuth tokens are not shpat_)
  const up = await c.sb.from("vx_connections").upsert({ workspace_id: c.ws, provider: "shopify", label: info.name, secret: seal(JSON.stringify({ shop, token: secret.token })), meta: { shop, currency: info.currencyCode, platform: "Shopify", canWrite: true, via: "app" }, updated_by: c.user.id, updated_at: new Date().toISOString() });
  if (up.error) throw new Error(up.error.message);
  await logEvent(c, "store_connected", { provider: "shopify", via: "app" });
  return json({ ok: true, shop, label: info.name });
});

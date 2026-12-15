import { ctx, route, json, requireWrite, HttpError } from "@/lib/ctx";
import { getConn } from "@/lib/conn";
import { seal } from "@/lib/crypto";
import { catalogCsv, clickToChat, syncCatalog, toCatalogItem, waNumber, type Product } from "@/lib/whatsapp";
import type { MetaConn } from "@/lib/meta";
import { logEvent } from "@/lib/fidelity/server";
export const maxDuration = 120;
export const dynamic = "force-dynamic";

/** The workspace's WhatsApp Business settings (number and Commerce catalogue). */
export const GET = route(async (req: Request) => {
  const c = await ctx(req);
  const { data } = await c.sb.from("vx_connections").select("label,meta").eq("workspace_id", c.ws).eq("provider", "whatsapp").maybeSingle();
  return json({ whatsapp: data ? { number: data.meta?.number || "", catalogId: data.meta?.catalogId || "", label: data.label } : null });
});

/* actions: connect {number, catalogId?} · link {text} · csv {products, brand} · sync {products, brand} */
export const POST = route(async (req: Request) => {
  const c = await ctx(req);
  const b = await req.json();
  if (b.action === "connect") {
    if (!["owner", "admin", "brand_manager"].includes(c.role)) throw new HttpError(403, "Ask an owner or brand manager to connect WhatsApp.", "forbidden");
    const number = waNumber(String(b.number || ""));
    const catalogId = String(b.catalogId || "").trim();
    if (catalogId && !/^\d{6,20}$/.test(catalogId)) throw new HttpError(400, "The catalogue ID is the number in Commerce Manager → Catalogue → Settings.");
    const up = await c.sb.from("vx_connections").upsert({ workspace_id: c.ws, provider: "whatsapp", label: "+" + number, secret: seal("{}"), meta: { number, catalogId }, updated_by: c.user.id, updated_at: new Date().toISOString() });
    if (up.error) throw new Error(up.error.message);
    return json({ ok: true, number, catalogId });
  }
  const { data: wa } = await c.sb.from("vx_connections").select("meta").eq("workspace_id", c.ws).eq("provider", "whatsapp").maybeSingle();
  if (b.action === "link") {
    if (!wa?.meta?.number) throw new HttpError(412, "Add your WhatsApp number first.");
    return json({ url: clickToChat(wa.meta.number, String(b.text || "")) });
  }
  const products: Product[] = (Array.isArray(b.products) ? b.products : []).slice(0, 2000);
  const brand = String(b.brand || "").slice(0, 100) || "Brand";
  const mapped = products.map((p) => toCatalogItem(p, brand, /^[A-Z]{3}$/.test(b.currency || "") ? b.currency : "INR"));
  const items = mapped.flatMap((m) => (m.item ? [m.item] : [])), problems = mapped.flatMap((m) => (m.problem ? [m.problem] : []));
  if (b.action === "csv") {
    await logEvent(c, "whatsapp_exported", { kind: "catalogue_csv", items: items.length });
    return json({ csv: catalogCsv(items), items: items.length, problems });
  }
  if (b.action === "sync") {
    requireWrite(c);
    if (!wa?.meta?.catalogId) throw new HttpError(412, "Add your Commerce catalogue ID first, or download the CSV and upload it in Commerce Manager.");
    if (!items.length) throw new HttpError(400, problems[0] || "No products to send.");
    const { data: meta } = await getConn<MetaConn>(c, "meta");
    const V = process.env.META_GRAPH_VERSION || "v23.0";
    const post = async (path: string, params: Record<string, string>) => {
      const r = await fetch(`https://graph.facebook.com/${V}/${path}`, { method: "POST", body: new URLSearchParams({ ...params, access_token: meta.userToken }) });
      const j = await r.json(); if (!r.ok || j.error) throw new HttpError(r.status === 403 || j?.error?.code === 200 ? 403 : 502, "Meta: " + (j?.error?.error_user_msg || j?.error?.message || r.status) + (j?.error?.code === 200 ? " Reconnect Instagram and allow catalogue management." : ""));
      return j;
    };
    const r = await syncCatalog(post, wa.meta.catalogId, items);
    await logEvent(c, "catalogue_synced", { channel: "whatsapp", sent: r.sent, errors: r.errors.length });
    return json({ ...r, skipped: problems });
  }
  throw new HttpError(400, "Unknown action");
});

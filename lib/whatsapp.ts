/* WhatsApp for Indian D2C brands (Release 2): Status creatives, click-to-chat links and the WhatsApp Business catalogue.
 *
 * - Status: 9:16. WhatsApp's help centre allows Status videos up to 90 seconds; HD is not offered for Status, so video
 *   is exported at 720×1280, which is what viewers receive anyway. Images go out at 1080×1920.
 * - Catalogue: WhatsApp Business shows the products of the Meta Commerce catalogue linked to the business. Kathavi keeps
 *   that catalogue in step through the Graph API's items_batch edge (UPDATE upserts; price as "18500.00 INR").
 * Pure functions here; the network call is injected so the batching and error handling are testable. */

export const STATUS = { maxVideoSec: 90, image: { w: 1080, h: 1920 }, video: { w: 720, h: 1280 }, maxBytes: 64 * 1024 * 1024 } as const;

export type StatusCheck = { kind: "image" | "video"; width: number; height: number; durationSec?: number; bytes?: number };
export function checkStatus(m: StatusCheck): string[] {
  const out: string[] = [];
  const ratio = m.width / m.height;
  if (Math.abs(ratio - 9 / 16) > 0.02) out.push(`Status is vertical 9:16; this is ${m.width}×${m.height}.`);
  if (m.kind === "video") {
    if (!m.durationSec || m.durationSec <= 0) out.push("Video length unknown.");
    else if (m.durationSec > STATUS.maxVideoSec) out.push(`Status videos can be up to ${STATUS.maxVideoSec} seconds; this one is ${Math.round(m.durationSec)}.`);
  }
  if (m.bytes && m.bytes > STATUS.maxBytes) out.push("The file is larger than WhatsApp sends without compressing it heavily; export a shorter or lighter version.");
  return out;
}

/** Splits a long reel into Status-length parts at scene boundaries, never longer than the limit. */
export function statusParts(sceneSec: number[], max = STATUS.maxVideoSec) {
  const parts: { from: number; to: number }[] = [];
  let start = 0, acc = 0;
  sceneSec.forEach((s) => {
    if (s > max) throw new Error("A single scene is longer than a Status allows.");
    if (acc + s > max) { parts.push({ from: start, to: start + acc }); start += acc; acc = 0; }
    acc += s;
  });
  if (acc > 0) parts.push({ from: start, to: start + acc });
  return parts;
}

/** Indian mobile numbers (+91, 10 digits from 6-9) or any E.164 number. Returns digits only, as wa.me expects. */
export function waNumber(raw: string): string {
  let d = String(raw || "").replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (/^0?[6-9]\d{9}$/.test(d)) d = "91" + d.replace(/^0/, "");
  if (d.startsWith("91") && d.length === 12 && !/^91[6-9]/.test(d)) throw new Error("That is not an Indian mobile number.");
  if (!/^[1-9]\d{7,14}$/.test(d)) throw new Error("Enter the WhatsApp number with country code, e.g. +91 98765 43210.");
  return d;
}

/** A click-to-chat link that opens WhatsApp with a ready message, e.g. for "Order on WhatsApp" buttons and captions. */
export function clickToChat(number: string, text = "") {
  const t = text.trim().slice(0, 1000);
  return `https://wa.me/${waNumber(number)}${t ? `?text=${encodeURIComponent(t)}` : ""}`;
}

/* ---------- catalogue ---------- */

export type Product = { ref?: string; sku?: string; name: string; price?: string; status?: string; facts?: string; image?: string; url?: string; collection?: string };
export type CatalogItem = { id: string; title: string; description: string; availability: "in stock" | "out of stock"; condition: "new"; price: string; link: string; image_link: string; brand: string; product_type?: string };

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

/** Kathavi catalogue product → Meta catalogue item. Products that cannot be listed honestly are returned as problems. */
export function toCatalogItem(p: Product, brand: string, currency = "INR"): { item: CatalogItem | null; problem: string | null } {
  const id = String(p.sku || p.ref || "").trim().slice(0, 100);
  const price = Number(String(p.price ?? "").replace(/[^\d.]/g, ""));
  if (!id) return { item: null, problem: `${p.name || "A product"}: no SKU or id.` };
  if (!p.name?.trim()) return { item: null, problem: `${id}: no name.` };
  if (!(price > 0)) return { item: null, problem: `${p.name}: no price.` };
  if (!/^https:\/\//.test(p.image || "")) return { item: null, problem: `${p.name}: needs a public https image.` };
  if (!/^https:\/\//.test(p.url || "")) return { item: null, problem: `${p.name}: needs its product page link.` };
  return {
    problem: null,
    item: {
      id, title: clip(p.name.trim(), 150), description: clip((p.facts || p.name).replace(/\s+/g, " ").trim(), 5000),
      availability: /out of stock|discontinued/i.test(p.status || "") ? "out of stock" : "in stock", condition: "new",
      price: `${price.toFixed(2)} ${currency}`, link: p.url!, image_link: p.image!, brand: clip(brand, 100), ...(p.collection ? { product_type: clip(p.collection, 750) } : {}),
    },
  };
}

export type Post = (path: string, params: Record<string, string>) => Promise<any>;
/** Upserts items in batches (Meta takes up to 5,000 a request; 500 keeps each call fast). Collects per-item errors. */
export async function syncCatalog(post: Post, catalogId: string, items: CatalogItem[], batch = 500) {
  if (!/^\d{6,20}$/.test(catalogId)) throw new Error("Enter the catalogue ID from Commerce Manager (digits only).");
  const handles: string[] = [], errors: { id: string; message: string }[] = [];
  for (let i = 0; i < items.length; i += batch) {
    const chunk = items.slice(i, i + batch);
    const r = await post(`${catalogId}/items_batch`, { item_type: "PRODUCT_ITEM", allow_upsert: "true", requests: JSON.stringify(chunk.map((data) => ({ method: "UPDATE", data }))) });
    for (const h of r?.handles || []) handles.push(h);
    for (const v of r?.validation_status || []) for (const e of v.errors || []) errors.push({ id: v.retailer_id, message: String(e.message || e).slice(0, 200) });
  }
  return { sent: items.length, handles, errors };
}

/** Feed file for Commerce Manager's manual upload, for brands that do not want to connect the API. */
export function catalogCsv(items: CatalogItem[]) {
  const cols: (keyof CatalogItem)[] = ["id", "title", "description", "availability", "condition", "price", "link", "image_link", "brand", "product_type"];
  const esc = (v: unknown) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [cols.join(","), ...items.map((it) => cols.map((c) => esc(it[c])).join(","))].join("\n") + "\n";
}

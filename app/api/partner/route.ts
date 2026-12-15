import { ctx, route, json, requireManage, HttpError } from "@/lib/ctx";
import { logEvent } from "@/lib/fidelity/server";
export const dynamic = "force-dynamic";

/** The workspace's design-partner status. */
export const GET = route(async (req: Request) => {
  const c = await ctx(req);
  const { data } = await c.sb.from("vx_workspaces").select("partner_code,partner_discount_pct,partner_until").eq("id", c.ws).maybeSingle();
  const active = !!data?.partner_until && Date.parse(data.partner_until) > Date.now();
  return json({ partner: active ? { discountPct: data!.partner_discount_pct, until: data!.partner_until } : null });
});

/** Redeem a design-partner code: {code}. Owners and admins only; the database makes it single-use and atomic. */
export const POST = route(async (req: Request) => {
  const c = await ctx(req); requireManage(c);
  const { code } = await req.json();
  if (!/^[A-Za-z0-9-]{6,32}$/.test(String(code || "").trim())) throw new HttpError(400, "Enter the invite code exactly as you received it.");
  const r = await c.sb.rpc("vx_redeem_partner", { ws: c.ws, p_code: String(code).trim() });
  if (r.error) {
    const m = r.error.message;
    throw new HttpError(m.includes("already_partner") ? 409 : 400, m.includes("already_partner") ? "This workspace is already a design partner." : m.includes("forbidden") ? "Only owners and admins can redeem a code." : "That code is not valid or has been used.");
  }
  await logEvent(c, "partner_redeemed", { discount: (r.data as any)?.discount_pct ?? null });
  return json({ partner: r.data });
});

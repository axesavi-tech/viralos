import { ctx, route, json } from "@/lib/ctx";
import { cleanEvent } from "@/lib/events";
export const dynamic = "force-dynamic";

/** Batched product events from the studio: {events:[{name, props}]}. Unknown names are dropped, not stored. */
export const POST = route(async (req: Request) => {
  const c = await ctx(req);
  const b = await req.json().catch(() => ({}));
  const rows = (Array.isArray(b.events) ? b.events : []).slice(0, 25).map(cleanEvent).filter(Boolean)
    .map((e: any) => ({ workspace_id: c.ws, user_id: c.user.id, name: e.name, props: e.props }));
  if (rows.length) { const r = await c.sb.from("vx_events").insert(rows); if (r.error) throw new Error(r.error.message); }
  return json({ ok: true, stored: rows.length });
});

/* Product analytics vocabulary. The studio may only send these names; the database also checks the format.
   They are what the release exit criteria are computed from (see vx_release_metrics). */
export const EVENTS = [
  "studio_opened", "brand_created", "brand_dna_done", "campaign_planned", "asset_generated", "asset_edited", "asset_approved", "asset_rejected",
  "asset_published", "fidelity_checked", "fidelity_locked", "memory_signal", "template_used", "copy_generated", "voice_generated",
  "festive_planned", "whatsapp_exported", "catalogue_synced", "store_connected", "plan_viewed", "checkout_started", "partner_redeemed",
  // Release 1 "Idea to story"
  "venture_created", "venture_step", "venture_lock", "venture_stage", "interview_sent", "interview_answered", "canvas_exported",
] as const;
export type EventName = (typeof EVENTS)[number];

/** Keeps only known events and small, flat, non-personal properties (no emails, phone numbers or free text over 120 chars). */
export function cleanEvent(e: any): { name: EventName; props: Record<string, string | number | boolean | null> } | null {
  if (!e || !EVENTS.includes(e.name)) return null;
  const props: Record<string, string | number | boolean | null> = {};
  for (const [k, v] of Object.entries(e.props || {}).slice(0, 12)) {
    if (!/^[a-z][a-zA-Z0-9_]{0,30}$/.test(k)) continue;
    if (typeof v === "number" && Number.isFinite(v)) props[k] = v;
    else if (typeof v === "boolean" || v === null) props[k] = v as any;
    else if (typeof v === "string" && v.length <= 120 && !/@|\+?\d[\d\s-]{8,}\d/.test(v)) props[k] = v;
  }
  return { name: e.name, props };
}

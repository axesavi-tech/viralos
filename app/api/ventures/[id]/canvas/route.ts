import { ctx, route } from "@/lib/ctx";
import { loadState } from "@/lib/venture/store";
import { renderCanvas } from "@/lib/venture/canvas";
import { logEvent } from "@/lib/fidelity/server";
export const dynamic = "force-dynamic";
/* The Venture Canvas as a printable page; ?download=1 saves it as an HTML file to share. */
export const GET = route(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const c = await ctx(req); const { id } = await params;
  const state = await loadState(c, id);
  const html = renderCanvas(state);
  await logEvent(c, "canvas_exported", { stage: state.venture.stage });
  const dl = new URL(req.url).searchParams.get("download") === "1";
  const name = state.venture.name.replace(/[^\p{L}\p{N} _-]+/gu, "").trim().slice(0, 60) || "venture";
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "SAMEORIGIN",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data:",
    ...(dl ? { "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name + " - Venture Canvas.html")}` } : {}) } });
});

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

/* Per-venture encryption at rest. Each venture gets its own AES-256-GCM key, derived on the server from the master key
   (VX_ENCRYPTION_KEY) and the venture id, so a copied row from one venture cannot be opened as another's, and the
   database alone holds nothing readable. The server can read it, because it must send it to the AI models: Kathavi
   says exactly that to founders, and never claims the operator cannot read their ideas. */

const master = () => {
  const k = process.env.VX_ENCRYPTION_KEY || "";
  if (!/^[0-9a-f]{64}$/i.test(k)) throw new Error("VX_ENCRYPTION_KEY must be 64 hex characters.");
  return Buffer.from(k, "hex");
};
const keyFor = (ventureId: string) => Buffer.from(hkdfSync("sha256", master(), Buffer.from(ventureId), Buffer.from("kathavi-venture-v1"), 32));

export function sealFor(ventureId: string, value: unknown) {
  const plain = typeof value === "string" ? "s:" + value : "j:" + JSON.stringify(value);
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", keyFor(ventureId), iv);
  c.setAAD(Buffer.from(ventureId));
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${iv.toString("base64")}.${c.getAuthTag().toString("base64")}.${enc.toString("base64")}`;
}
export function openFor<T = any>(ventureId: string, sealed: string): T {
  const [v, iv, tag, data] = String(sealed || "").split(".");
  if (v !== "v1" || !iv || !tag || data === undefined) throw new Error("unreadable record");
  const d = createDecipheriv("aes-256-gcm", keyFor(ventureId), Buffer.from(iv, "base64"));
  d.setAAD(Buffer.from(ventureId)); d.setAuthTag(Buffer.from(tag, "base64"));
  const s = Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8");
  return (s.startsWith("j:") ? JSON.parse(s.slice(2)) : s.slice(2)) as T;
}
/** Open, or null when a record cannot be read (wrong key, damaged), so one bad row never blanks a whole venture. */
export function tryOpen<T = any>(ventureId: string, sealed: string): T | null { try { return openFor<T>(ventureId, sealed); } catch { return null; } }

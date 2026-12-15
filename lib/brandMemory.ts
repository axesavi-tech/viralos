/* Brand memory (Release 1). Every accept, edit and reject the owner makes is a signal. Recent, repeated signals outweigh
   old, single ones; an explicit "always" or "never" outweighs any number of silent approvals. The summary is added to
   every writing and design prompt, so Kathavi stops repeating what the brand already turned down.

   Pure functions: the route reads rows from vx_brand_memory and passes them in. */

export type Kind = "approve" | "edit" | "reject" | "prefer" | "avoid";
export type Facet = "tone" | "copy" | "colour" | "layout" | "template" | "imagery" | "music" | "format" | "language" | "claim" | "other";
export type Signal = { kind: Kind; facet: Facet; value: string; note?: string | null; created_at: string };
export type Lean = { facet: Facet; value: string; score: number; count: number; explicit: boolean; last: string };
export type Profile = { prefer: Lean[]; avoid: Lean[]; signals: number };

export const KINDS: Kind[] = ["approve", "edit", "reject", "prefer", "avoid"];
export const FACETS: Facet[] = ["tone", "copy", "colour", "layout", "template", "imagery", "music", "format", "language", "claim", "other"];
const WEIGHT: Record<Kind, number> = { prefer: 3, approve: 1, edit: -0.4, reject: -1.5, avoid: -3 };
export const HALF_LIFE_DAYS = 60;

const norm = (v: string) => v.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

export function validSignal(s: any): s is Omit<Signal, "created_at"> {
  return !!s && KINDS.includes(s.kind) && FACETS.includes(s.facet) && typeof s.value === "string" && s.value.trim().length >= 1 && s.value.length <= 300 && (s.note == null || (typeof s.note === "string" && s.note.length <= 300));
}

export function summarise(signals: Signal[], now = Date.now(), limit = 8): Profile {
  const acc = new Map<string, Lean>();
  for (const s of signals) {
    const ageDays = Math.max(0, (now - Date.parse(s.created_at)) / 86_400_000);
    const decay = s.kind === "prefer" || s.kind === "avoid" ? 1 : 0.5 ** (ageDays / HALF_LIFE_DAYS); // explicit rules do not fade
    const key = s.facet + "\u0000" + norm(s.value);
    const cur = acc.get(key) || { facet: s.facet, value: s.value.trim(), score: 0, count: 0, explicit: false, last: s.created_at };
    cur.score += WEIGHT[s.kind] * decay; cur.count++;
    if (s.kind === "prefer" || s.kind === "avoid") { cur.explicit = true; cur.value = s.value.trim(); }
    if (s.created_at > cur.last) cur.last = s.created_at;
    acc.set(key, cur);
  }
  const all = [...acc.values()].map((l) => ({ ...l, score: Math.round(l.score * 100) / 100 }));
  // one silent approval is not a preference; one explicit rule is
  const prefer = all.filter((l) => l.score >= (l.explicit ? 0.5 : 1.8)).sort((a, b) => Number(b.explicit) - Number(a.explicit) || b.score - a.score).slice(0, limit);
  const avoid = all.filter((l) => l.score <= (l.explicit ? -0.5 : -1.4)).sort((a, b) => Number(b.explicit) - Number(a.explicit) || a.score - b.score).slice(0, limit);
  return { prefer, avoid, signals: signals.length };
}

const LABEL: Record<Facet, string> = { tone: "Tone", copy: "Wording", colour: "Colour", layout: "Layout", template: "Template", imagery: "Imagery", music: "Music", format: "Format", language: "Language", claim: "Claims", other: "Other" };

/** The block added to prompts. Empty when there is nothing learned yet, so new brands get clean prompts. */
export function memoryPrompt(p: Profile): string {
  if (!p.prefer.length && !p.avoid.length) return "";
  const line = (l: Lean) => `- ${LABEL[l.facet]}: ${l.value}${l.explicit ? " (the owner's rule)" : ""}`;
  return [
    "WHAT THIS BRAND HAS TAUGHT US (from the owner's approvals, edits and rejections; follow it unless the brief says otherwise):",
    ...(p.prefer.length ? ["Keep doing:", ...p.prefer.map(line)] : []),
    ...(p.avoid.length ? ["Never do:", ...p.avoid.map(line)] : []),
  ].join("\n");
}

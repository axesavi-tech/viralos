import { test } from "node:test";
import assert from "node:assert/strict";
const BM = await import("../lib/brandMemory.ts");
const EV = await import("../lib/events.ts");

const NOW = Date.parse("2027-03-01T00:00:00Z");
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
const sig = (kind: any, facet: any, value: string, days = 1) => ({ kind, facet, value, created_at: ago(days) });

test("brand memory: one silent approval is not yet a preference", () => {
  const p = BM.summarise([sig("approve", "tone", "Warm, unhurried")], NOW);
  assert.equal(p.prefer.length, 0); assert.equal(BM.memoryPrompt(p), "");
});

test("brand memory: repeated approvals become a preference; an explicit rule wins immediately", () => {
  const p = BM.summarise([sig("approve", "tone", "Warm, unhurried"), sig("approve", "tone", "warm,  unhurried "), sig("prefer", "copy", "Say 'handwoven', never 'handmade'")], NOW);
  assert.deepEqual(p.prefer.map((l) => l.value), ["Say 'handwoven', never 'handmade'", "Warm, unhurried"], "explicit first, duplicates merged case- and space-insensitively");
  assert.equal(p.prefer[1].count, 2);
});

test("brand memory: rejections and 'never' rules land in avoid; old signals fade, rules do not", () => {
  const p = BM.summarise([
    sig("reject", "colour", "Neon green"), sig("reject", "colour", "Neon green", 3),
    sig("avoid", "claim", "Pure silk (it is a silk-cotton blend)", 400),
    sig("reject", "layout", "Busy collage", 400), sig("reject", "layout", "Busy collage", 410),
  ], NOW);
  const values = p.avoid.map((l) => l.value);
  assert.ok(values.includes("Neon green"));
  assert.ok(values.includes("Pure silk (it is a silk-cotton blend)"), "an explicit rule from a year ago still applies");
  assert.ok(!values.includes("Busy collage"), "two rejections over a year old have faded");
});

test("brand memory: approvals then later rejections of the same thing cancel out", () => {
  const p = BM.summarise([sig("approve", "template", "kc-lx-foil", 30), sig("approve", "template", "kc-lx-foil", 25), sig("reject", "template", "kc-lx-foil", 2), sig("reject", "template", "kc-lx-foil", 1)], NOW);
  assert.ok(!p.prefer.some((l) => l.value === "kc-lx-foil"));
});

test("brand memory prompt names the owner's rules and is empty for a new brand", () => {
  const p = BM.summarise([sig("avoid", "copy", "The word 'cheap'"), sig("prefer", "language", "Odia greetings for Rath Yatra")], NOW);
  const t = BM.memoryPrompt(p);
  assert.match(t, /Keep doing:\n- Language: Odia greetings for Rath Yatra \(the owner's rule\)/);
  assert.match(t, /Never do:\n- Wording: The word 'cheap' \(the owner's rule\)/);
  assert.equal(BM.memoryPrompt(BM.summarise([], NOW)), "");
});

test("brand memory signal validation", () => {
  assert.ok(BM.validSignal({ kind: "reject", facet: "colour", value: "Neon" }));
  for (const bad of [{ kind: "love", facet: "colour", value: "x" }, { kind: "reject", facet: "smell", value: "x" }, { kind: "reject", facet: "colour", value: "" }, { kind: "reject", facet: "colour", value: "x".repeat(301) }, null])
    assert.ok(!BM.validSignal(bad));
});

test("events: unknown names dropped; personal data and nested values stripped", () => {
  assert.equal(EV.cleanEvent({ name: "hacked", props: {} }), null);
  const e = EV.cleanEvent({ name: "asset_approved", props: { edited: false, score: 91, email: "a@b.in", phone: "+91 98765 43210", nested: { x: 1 }, "Bad Key": 1, note: "x".repeat(200), format: "reel" } });
  assert.deepEqual(e, { name: "asset_approved", props: { edited: false, score: 91, format: "reel" } });
});

test("curation: exactly 50 reels + 50 posts, all real, no duplicates, beachhead families only", async () => {
  const { inventory } = await import("../scripts/template-inventory.mjs");
  const { curate, DEFERRED } = await import("../scripts/curate-templates.mjs");
  const inv = inventory(), list = curate(inv), ids = list.map((t: any) => t.id);
  assert.equal(list.filter((t: any) => t.kind === "reel").length, 50);
  assert.equal(list.filter((t: any) => t.kind === "post").length, 50);
  assert.equal(new Set(ids).size, 100);
  const all = new Set(inv.map((t: any) => t.id));
  assert.ok(ids.every((i: string) => all.has(i)));
  assert.ok(!list.some((t: any) => DEFERRED.includes(t.fam)));
  assert.ok(list.filter((t: any) => t.fam === "Festive India").length >= 8, "festive templates matter for the beachhead");
});

test("curation: the generated studio file matches the script (no hand edits, no drift)", async () => {
  const { readFileSync } = await import("node:fs");
  const { curate } = await import("../scripts/curate-templates.mjs");
  const src = readFileSync(new URL("../public/studio/curated.js", import.meta.url), "utf8");
  const json = JSON.parse(src.match(/window\.KATHAVI_CURATED = (\{.*?\});/)![1]);
  assert.deepEqual(json.ids, curate().map((t: any) => t.id));
});

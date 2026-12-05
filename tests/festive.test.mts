import { test } from "node:test";
import assert from "node:assert/strict";
const F = await import("../lib/festive.ts");
const ALL = [...F.MOMENTS, ...F.WEDDING_SEASONS];
const dow = (iso: string) => new Date(iso + "T00:00:00Z").getUTCDay(); // 0 = Sunday

test("calendar data: valid dates, unique ids, chronological, inside the verified window", () => {
  const ids = new Set<string>();
  let prev = "";
  for (const m of F.MOMENTS) {
    assert.match(m.date, /^\d{4}-\d{2}-\d{2}$/); assert.ok(!isNaN(Date.parse(m.date)), m.id);
    if (m.end) assert.ok(m.end >= m.date, m.id);
    assert.ok(m.date >= F.COVERAGE.from && (m.end || m.date) <= "2028-06-30", m.id);
    assert.ok(!ids.has(m.id), "duplicate " + m.id); ids.add(m.id);
    assert.ok(m.date >= prev, "out of order at " + m.id); prev = m.date;
    for (const v of Object.values(m.fit)) assert.ok(v! >= 0 && v! <= 3, m.id);
    if (/eid/.test(m.id)) assert.equal(m.approx, true, "Islamic festivals depend on the moon: " + m.id);
  }
});

test("calendar data: sourced anchor dates (Drik Panchang and public calendars, checked Dec 2026)", () => {
  const at = (id: string) => ALL.find((m) => m.id === id)!.date;
  const golden: Record<string, string> = {
    "holi-2027": "2027-03-22", "new-year-west-2027": "2027-04-07", "akshaya-2027": "2027-05-09", "rath-2027": "2027-07-05", "rakhi-2027": "2027-08-17",
    "ganesh-2027": "2027-09-04", "onam-2027": "2027-09-12", "dussehra-2027": "2027-10-09", "karwa-2027": "2027-10-18", "dhanteras-2027": "2027-10-27",
    "diwali-2027": "2027-10-29", "holi-2028": "2028-03-11", "akshaya-2028": "2028-04-27", "new-year-west-2028": "2028-03-26",
  };
  for (const [id, d] of Object.entries(golden)) assert.equal(at(id), d, id);
  assert.equal(dow(at("diwali-2027")), 5, "Diwali 2027 is a Friday");
  assert.equal(dow(at("holi-2027")), 1, "Holi 2027 is a Monday");
  assert.equal(dow(at("akshaya-2027")), 0, "Akshaya Tritiya 2027 is a Sunday");
  for (const id of ["mothers-2027", "mothers-2028"]) { const d = at(id); assert.equal(dow(d), 0); assert.ok(+d.slice(8) >= 8 && +d.slice(8) <= 14, "second Sunday of May"); }
  const bf = at("black-friday-2027"); assert.equal(dow(bf), 5); assert.equal(dow(F.addDays(bf, -1)), 4); assert.ok(+bf.slice(8) >= 23 && +bf.slice(8) <= 29, "day after the fourth Thursday");
});

test("date helpers", () => {
  assert.equal(F.addDays("2027-10-29", -21), "2027-10-08");
  assert.equal(F.addDays("2028-02-28", 1), "2028-02-29", "2028 is a leap year");
  assert.equal(F.daysBetween("2027-12-31", "2028-01-01"), 1);
});

test("Iraaya (handloom sarees, Odisha + Maharashtra): Odia moments, Odia copy, lead times", () => {
  const p = F.plan({ categories: ["saree", "craft"], regions: ["OD", "MH"], from: "2027-01-01", to: "2027-12-31", shipDays: 6 });
  const ids = p.moments.map((m) => m.id);
  for (const id of ["nuakhai-2027", "raja-2027", "rath-2027", "durga-puja-2027", "diwali-2027", "new-year-west-2027"]) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes("onam-2027"), "Kerala-only festival is not for an Odisha/Maharashtra brand");
  assert.deepEqual(p.moments.find((m) => m.id === "nuakhai-2027")!.languages, ["or", "en"]);
  assert.ok(p.moments.find((m) => m.id === "new-year-west-2027")!.languages.includes("mr"));
  const diwali = p.entries.filter((e) => e.momentId === "diwali-2027");
  const byStage = Object.fromEntries(diwali.map((e) => [e.stage, e.date]));
  assert.equal(byStage.tease, "2027-10-08"); assert.equal(byStage.launch, "2027-10-15"); assert.equal(byStage["last-order"], "2027-10-23"); assert.equal(byStage["day-of"], "2027-10-29");
  assert.equal(byStage["thank-you"], "2027-11-02", "two days after the five-day festival ends");
  assert.ok(diwali.every((e) => e.languages.includes("or") && e.languages.includes("mr")));
});

test("jewellery brand: Akshaya Tritiya and Dhanteras rank at the top; a food-only brand skips Karwa Chauth", () => {
  const j = F.plan({ categories: ["jewellery"], regions: ["DL"], from: "2027-01-01", to: "2027-12-31", weddings: false });
  const top = [...j.moments].sort((a, z) => z.score - a.score).slice(0, 6).map((m) => m.id);
  for (const id of ["akshaya-2027", "dhanteras-2027", "karwa-2027"]) assert.ok(top.includes(id), id + " in " + top);
  const f = F.plan({ categories: ["food"], regions: ["DL"], from: "2027-01-01", to: "2027-12-31", weddings: false });
  assert.ok(!f.moments.some((m) => m.id === "karwa-2027"));
});

test("wedding seasons are included by default and can be turned off", () => {
  const w = F.plan({ categories: ["saree"], regions: ["UP"], from: "2027-01-01", to: "2027-06-30" });
  assert.ok(w.entries.some((e) => e.stage === "season-open" && e.approx));
  assert.ok(!F.plan({ categories: ["saree"], regions: ["UP"], from: "2027-01-01", to: "2027-06-30", weddings: false }).entries.some((e) => e.stage.startsWith("season")));
});

test("never more than the chosen number of posts a day, and a big day keeps its greeting", () => {
  const p = F.plan({ categories: ["saree", "ethnicwear", "jewellery", "beauty", "home", "general"], regions: ["WB", "DL", "GJ"], from: "2027-09-01", to: "2027-11-15", perDay: 1 });
  const counts = new Map<string, number>(); p.entries.forEach((e) => counts.set(e.date, (counts.get(e.date) || 0) + 1));
  assert.ok([...counts.values()].every((n) => n <= 1));
  assert.ok(p.dropped > 0);
  assert.ok(p.entries.some((e) => e.momentId === "diwali-2027" && e.stage === "day-of"));
});

test("planning only inside the range asked, with sane input checks", () => {
  const p = F.plan({ categories: ["saree"], regions: ["OD"], from: "2027-10-01", to: "2027-10-31" });
  assert.ok(p.entries.every((e) => e.date >= "2027-10-01" && e.date <= "2027-10-31"));
  assert.throws(() => F.plan({ categories: [], from: "2027-01-01", to: "2027-02-01" }), /category/);
  assert.throws(() => F.plan({ categories: ["saree"], from: "2027-03-01", to: "2027-01-01" }), /date range/);
  assert.throws(() => F.plan({ categories: ["saree"], from: "2027-01-01", to: "2028-06-30" }), /a year/);
  assert.equal(F.plan({ categories: ["saree"], from: "2029-01-01", to: "2029-06-30" }).entries.length, 0, "no guessed dates outside the verified window");
});

test("every Indian state maps to supported languages", async () => {
  const { isLang } = await import("../lib/lang.ts");
  for (const [r, langs] of Object.entries(F.REGION_LANGUAGE)) assert.ok(langs.length && langs.every(isLang), r);
});

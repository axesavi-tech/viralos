/* Kathavi festive & wedding-season planner (Release 2). Pure data and rules: no AI, no network, fully tested.
 *
 * Dates: Jan 2027 - Jun 2028 from Drik Panchang and cross-checked public calendars (Dec 2026). Lunar festivals can
 * move by a day between regions and panchangs; those carry `approx: true` and the studio says "confirm locally".
 * Islamic festivals depend on the moon sighting and are always approximate. Nothing outside the verified window is
 * guessed: the planner simply has no moments there. */

import type { LangCode } from "./lang";

export type Category = "saree" | "ethnicwear" | "jewellery" | "home" | "craft" | "beauty" | "food" | "general";
export type Region = "AP" | "AS" | "BR" | "CG" | "DL" | "GJ" | "HP" | "HR" | "JH" | "KA" | "KL" | "MH" | "MP" | "OD" | "PB" | "RJ" | "TG" | "TN" | "TR" | "UK" | "UP" | "WB" | "GA";
export type Moment = {
  id: string; name: string; date: string; end?: string; kind: "festival" | "season" | "sale" | "civic";
  regions: Region[] | "all"; approx?: boolean; gifting?: boolean;
  /** 0-3 per category: how much buying this moment drives (3 = the year's peak for that category) */
  fit: Partial<Record<Category, number>>;
  note?: string;
};

const ALL = "all" as const;
const NORTH: Region[] = ["DL", "HR", "PB", "RJ", "UP", "MP", "UK", "HP", "BR", "JH", "CG"];
const EAST: Region[] = ["WB", "OD", "AS", "TR", "BR", "JH"];

/** Moment list, chronological. `fit` is editorial judgement for the beachhead categories; dates are sourced. */
export const MOMENTS: Moment[] = [
  { id: "lohri-2027", name: "Lohri", date: "2027-01-13", kind: "festival", regions: ["PB", "HR", "DL", "HP"], fit: { ethnicwear: 2, saree: 1, jewellery: 1, food: 2, general: 1 } },
  { id: "sankranti-2027", name: "Makar Sankranti / Pongal / Uttarayan", date: "2027-01-14", end: "2027-01-17", approx: true, kind: "festival", regions: ALL, gifting: true, fit: { saree: 2, ethnicwear: 2, home: 2, food: 3, craft: 1, general: 1 }, note: "Pongal in Tamil Nadu, Uttarayan in Gujarat, Bhogali Bihu in Assam." },
  { id: "republic-2027", name: "Republic Day sale", date: "2027-01-26", kind: "sale", regions: ALL, fit: { saree: 1, ethnicwear: 2, jewellery: 1, home: 2, beauty: 2, general: 2 } },
  { id: "vasant-2027", name: "Vasant Panchami", date: "2027-02-11", kind: "festival", regions: ALL, fit: { saree: 2, ethnicwear: 2, general: 1 }, note: "Saraswati Puja in Bengal and Odisha; yellow is worn." },
  { id: "valentine-2027", name: "Valentine's Day", date: "2027-02-14", kind: "civic", regions: ALL, gifting: true, fit: { jewellery: 3, beauty: 2, craft: 1, saree: 1, general: 1 } },
  { id: "shivratri-2027", name: "Maha Shivratri", date: "2027-03-06", approx: true, kind: "festival", regions: ALL, fit: { general: 1, ethnicwear: 1 } },
  { id: "eid-fitr-2027", name: "Eid al-Fitr", date: "2027-03-10", approx: true, kind: "festival", regions: ALL, gifting: true, fit: { ethnicwear: 3, jewellery: 2, food: 3, home: 1, beauty: 2, general: 1 }, note: "Depends on the moon sighting." },
  { id: "holi-2027", name: "Holi", date: "2027-03-22", kind: "festival", regions: ALL, gifting: true, fit: { ethnicwear: 2, food: 2, beauty: 2, home: 1, saree: 1, general: 2 }, note: "Holika Dahan the evening before (21 March)." },
  { id: "new-year-west-2027", name: "Gudi Padwa / Ugadi / Chaitra Navratri", date: "2027-04-07", kind: "festival", regions: ["MH", "GA", "KA", "AP", "TG", ...NORTH], fit: { saree: 3, ethnicwear: 2, jewellery: 2, home: 2, general: 1 } },
  { id: "new-year-solar-2027", name: "Baisakhi / Puthandu / Pana Sankranti / Vishu / Pohela Boishakh", date: "2027-04-14", end: "2027-04-15", approx: true, kind: "festival", regions: ["PB", "HR", "TN", "OD", "KL", "WB", "AS", "TR"], fit: { saree: 3, ethnicwear: 2, jewellery: 2, home: 1, food: 2, general: 1 }, note: "Regional new years: Punjab, Tamil Nadu, Odisha, Kerala, Bengal and Assam." },
  { id: "ram-navami-2027", name: "Ram Navami", date: "2027-04-15", approx: true, kind: "festival", regions: NORTH, fit: { general: 1 } },
  { id: "akshaya-2027", name: "Akshaya Tritiya", date: "2027-05-09", kind: "festival", regions: ALL, gifting: true, fit: { jewellery: 3, saree: 2, home: 1, general: 1 }, note: "The year's biggest gold- and silk-buying day after Dhanteras." },
  { id: "mothers-2027", name: "Mother's Day", date: "2027-05-09", kind: "civic", regions: ALL, gifting: true, fit: { saree: 2, jewellery: 2, beauty: 3, craft: 2, home: 1, general: 2 } },
  { id: "eid-adha-2027", name: "Eid al-Adha (Bakrid)", date: "2027-05-17", approx: true, kind: "festival", regions: ALL, fit: { ethnicwear: 2, food: 2, general: 1 }, note: "Depends on the moon sighting." },
  { id: "raja-2027", name: "Raja Parba", date: "2027-06-14", end: "2027-06-16", approx: true, kind: "festival", regions: ["OD"], gifting: true, fit: { saree: 3, ethnicwear: 2, jewellery: 1, food: 2, craft: 1 }, note: "Odisha's festival of womanhood: new saree and jewellery." },
  { id: "eoss-summer-2027", name: "End-of-season sale (summer)", date: "2027-06-20", end: "2027-07-20", kind: "sale", regions: ALL, fit: { ethnicwear: 2, saree: 1, beauty: 1, home: 1, general: 2 } },
  { id: "rath-2027", name: "Rath Yatra", date: "2027-07-05", kind: "festival", regions: ["OD", "WB", "GJ"], fit: { saree: 2, craft: 2, ethnicwear: 1, general: 1 }, note: "Puri; Sambalpuri and Bomkai weaves are worn and gifted." },
  { id: "teej-2027", name: "Hariyali Teej", date: "2027-08-04", kind: "festival", regions: ["RJ", "HR", "UP", "MP", "BR", "DL"], gifting: true, fit: { saree: 3, ethnicwear: 3, jewellery: 2, beauty: 2 }, note: "Green sarees and bangles; Sawan." },
  { id: "independence-2027", name: "Independence Day sale", date: "2027-08-15", kind: "sale", regions: ALL, fit: { saree: 1, ethnicwear: 2, craft: 2, home: 2, general: 2 }, note: "Handloom and 'Made in India' stories land well." },
  { id: "rakhi-2027", name: "Raksha Bandhan", date: "2027-08-17", approx: true, kind: "festival", regions: ALL, gifting: true, fit: { jewellery: 2, food: 3, craft: 2, beauty: 2, saree: 2, general: 2 } },
  { id: "janmashtami-2027", name: "Janmashtami", date: "2027-08-25", approx: true, kind: "festival", regions: ALL, fit: { ethnicwear: 1, food: 1, home: 1, general: 1 } },
  { id: "ganesh-2027", name: "Ganesh Chaturthi", date: "2027-09-04", kind: "festival", regions: ["MH", "GA", "KA", "AP", "TG", "GJ"], fit: { saree: 2, ethnicwear: 2, home: 2, food: 2, general: 1 } },
  { id: "nuakhai-2027", name: "Nuakhai", date: "2027-09-05", approx: true, kind: "festival", regions: ["OD"], gifting: true, fit: { saree: 3, ethnicwear: 2, food: 2, craft: 1 }, note: "Western Odisha's harvest festival: new clothes, Sambalpuri above all." },
  { id: "onam-2027", name: "Onam", date: "2027-09-12", kind: "festival", regions: ["KL"], gifting: true, fit: { saree: 3, ethnicwear: 2, jewellery: 2, food: 2, home: 1 }, note: "Kasavu sarees and mundu." },
  { id: "navratri-2027", name: "Navratri", date: "2027-09-30", end: "2027-10-08", kind: "festival", regions: ["GJ", "MH", "RJ", "MP", "UP", "DL", "KA", "TG", "AP"], fit: { ethnicwear: 3, saree: 3, jewellery: 3, beauty: 2, general: 1 }, note: "Nine nights, nine colours; chaniya choli and garba." },
  { id: "durga-puja-2027", name: "Durga Puja", date: "2027-10-05", end: "2027-10-09", kind: "festival", regions: EAST, gifting: true, fit: { saree: 3, ethnicwear: 3, jewellery: 2, beauty: 2, home: 1, food: 2, general: 2 }, note: "Shashthi to Dashami; a new saree for each day." },
  { id: "dussehra-2027", name: "Dussehra / Vijayadashami", date: "2027-10-09", kind: "festival", regions: ALL, fit: { saree: 2, ethnicwear: 2, jewellery: 2, home: 1, general: 1 } },
  { id: "karwa-2027", name: "Karwa Chauth", date: "2027-10-18", kind: "festival", regions: NORTH, gifting: true, fit: { saree: 3, ethnicwear: 2, jewellery: 3, beauty: 3 } },
  { id: "dhanteras-2027", name: "Dhanteras", date: "2027-10-27", kind: "festival", regions: ALL, gifting: true, fit: { jewellery: 3, home: 3, general: 2 }, note: "Gold, silver and new things for the home." },
  { id: "diwali-2027", name: "Diwali", date: "2027-10-29", end: "2027-10-31", kind: "festival", regions: ALL, gifting: true, fit: { saree: 3, ethnicwear: 3, jewellery: 3, home: 3, craft: 3, beauty: 3, food: 3, general: 3 }, note: "Govardhan Puja 30 Oct, Bhai Dooj 31 Oct." },
  { id: "chhath-2027", name: "Chhath Puja", date: "2027-11-04", approx: true, kind: "festival", regions: ["BR", "JH", "UP"], fit: { saree: 2, ethnicwear: 1, food: 1 } },
  { id: "gurpurab-2027", name: "Guru Nanak Jayanti", date: "2027-11-13", approx: true, kind: "festival", regions: ["PB", "HR", "DL"], fit: { general: 1, food: 1 } },
  { id: "black-friday-2027", name: "Black Friday / Cyber Monday", date: "2027-11-26", end: "2027-11-29", kind: "sale", regions: ALL, fit: { beauty: 3, jewellery: 2, ethnicwear: 2, home: 2, general: 2 } },
  { id: "christmas-2027", name: "Christmas & New Year", date: "2027-12-25", end: "2027-12-31", kind: "festival", regions: ALL, gifting: true, fit: { jewellery: 2, beauty: 2, home: 2, craft: 2, food: 3, general: 2 } },
  { id: "eoss-winter-2027", name: "End-of-season sale (winter)", date: "2027-12-26", end: "2028-01-25", kind: "sale", regions: ALL, fit: { ethnicwear: 2, saree: 1, home: 1, general: 2 } },
  { id: "lohri-2028", name: "Lohri", date: "2028-01-13", kind: "festival", regions: ["PB", "HR", "DL", "HP"], fit: { ethnicwear: 2, saree: 1, jewellery: 1, food: 2, general: 1 } },
  { id: "sankranti-2028", name: "Makar Sankranti / Pongal / Uttarayan", date: "2028-01-15", end: "2028-01-18", approx: true, kind: "festival", regions: ALL, gifting: true, fit: { saree: 2, ethnicwear: 2, home: 2, food: 3, craft: 1, general: 1 } },
  { id: "republic-2028", name: "Republic Day sale", date: "2028-01-26", kind: "sale", regions: ALL, fit: { saree: 1, ethnicwear: 2, jewellery: 1, home: 2, beauty: 2, general: 2 } },
  { id: "valentine-2028", name: "Valentine's Day", date: "2028-02-14", kind: "civic", regions: ALL, gifting: true, fit: { jewellery: 3, beauty: 2, craft: 1, saree: 1, general: 1 } },
  { id: "shivratri-2028", name: "Maha Shivratri", date: "2028-02-22", approx: true, kind: "festival", regions: ALL, fit: { general: 1, ethnicwear: 1 } },
  { id: "eid-fitr-2028", name: "Eid al-Fitr", date: "2028-02-27", approx: true, kind: "festival", regions: ALL, gifting: true, fit: { ethnicwear: 3, jewellery: 2, food: 3, home: 1, beauty: 2, general: 1 }, note: "Depends on the moon sighting." },
  { id: "holi-2028", name: "Holi", date: "2028-03-11", kind: "festival", regions: ALL, gifting: true, fit: { ethnicwear: 2, food: 2, beauty: 2, home: 1, saree: 1, general: 2 } },
  { id: "new-year-west-2028", name: "Gudi Padwa / Ugadi / Chaitra Navratri", date: "2028-03-26", kind: "festival", regions: ["MH", "GA", "KA", "AP", "TG", ...NORTH], fit: { saree: 3, ethnicwear: 2, jewellery: 2, home: 2, general: 1 } },
  { id: "new-year-solar-2028", name: "Baisakhi / Puthandu / Pana Sankranti / Vishu / Pohela Boishakh", date: "2028-04-13", end: "2028-04-14", approx: true, kind: "festival", regions: ["PB", "HR", "TN", "OD", "KL", "WB", "AS", "TR"], fit: { saree: 3, ethnicwear: 2, jewellery: 2, home: 1, food: 2, general: 1 } },
  { id: "akshaya-2028", name: "Akshaya Tritiya", date: "2028-04-27", kind: "festival", regions: ALL, gifting: true, fit: { jewellery: 3, saree: 2, home: 1, general: 1 } },
  { id: "eid-adha-2028", name: "Eid al-Adha (Bakrid)", date: "2028-05-05", approx: true, kind: "festival", regions: ALL, fit: { ethnicwear: 2, food: 2, general: 1 }, note: "Depends on the moon sighting." },
  { id: "mothers-2028", name: "Mother's Day", date: "2028-05-14", kind: "civic", regions: ALL, gifting: true, fit: { saree: 2, jewellery: 2, beauty: 3, craft: 2, home: 1, general: 2 } },
  { id: "eoss-summer-2028", name: "End-of-season sale (summer)", date: "2028-06-20", end: "2028-06-30", kind: "sale", regions: ALL, fit: { ethnicwear: 2, saree: 1, beauty: 1, home: 1, general: 2 } },
];

/** Hindu wedding seasons (North Indian panchang; muhurat dates vary by community, so windows are approximate). */
export const WEDDING_SEASONS: Moment[] = [
  { id: "wedding-2027-spring", name: "Wedding season", date: "2027-01-15", end: "2027-03-14", approx: true, kind: "season", regions: ALL, gifting: true, fit: { saree: 3, ethnicwear: 3, jewellery: 3, beauty: 2, home: 1, craft: 1 }, note: "After Kharmas; February is the peak month." },
  { id: "wedding-2027-summer", name: "Wedding season", date: "2027-04-15", end: "2027-07-10", approx: true, kind: "season", regions: ALL, gifting: true, fit: { saree: 3, ethnicwear: 3, jewellery: 3, beauty: 2, home: 1, craft: 1 }, note: "May is among the busiest months; no muhurats in Chaturmas (mid-July to November)." },
  { id: "wedding-2027-winter", name: "Wedding season", date: "2027-11-10", end: "2027-12-15", approx: true, kind: "season", regions: ALL, gifting: true, fit: { saree: 3, ethnicwear: 3, jewellery: 3, beauty: 2, home: 1, craft: 1 }, note: "Opens after Dev Uthani Ekadashi." },
  { id: "wedding-2028-spring", name: "Wedding season", date: "2028-01-16", end: "2028-03-10", approx: true, kind: "season", regions: ALL, gifting: true, fit: { saree: 3, ethnicwear: 3, jewellery: 3, beauty: 2, home: 1, craft: 1 } },
  { id: "wedding-2028-summer", name: "Wedding season", date: "2028-04-14", end: "2028-06-30", approx: true, kind: "season", regions: ALL, gifting: true, fit: { saree: 3, ethnicwear: 3, jewellery: 3, beauty: 2, home: 1, craft: 1 } },
];

export const COVERAGE = { from: "2027-01-01", to: "2028-06-30" } as const;

/** The language most of a state's customers read. Malayalam, Punjabi and Assamese are not yet supported: Hinglish/English. */
export const REGION_LANGUAGE: Record<Region, LangCode[]> = {
  MH: ["mr", "hi"], GA: ["en"], GJ: ["gu"], TN: ["ta"], KA: ["kn"], AP: ["te"], TG: ["te", "hi-Latn"], WB: ["bn"], TR: ["bn"], AS: ["en"], OD: ["or"], KL: ["en"],
  PB: ["hi-Latn"], HR: ["hi", "hi-Latn"], DL: ["hi-Latn", "hi"], HP: ["hi"], UK: ["hi"], UP: ["hi"], MP: ["hi"], RJ: ["hi"], BR: ["hi"], JH: ["hi"], CG: ["hi"],
};

/* ---------- date helpers (UTC calendar days, no time zones involved) ---------- */
const day = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
export const addDays = (iso: string, n: number) => new Date(day(iso) + n * 86_400_000).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((day(b) - day(a)) / 86_400_000);

/* ---------- planning ---------- */

export type BrandInput = { categories: Category[]; regions?: Region[]; from: string; to: string; shipDays?: number; perDay?: number; weddings?: boolean; minFit?: number };
export type Stage = "tease" | "launch" | "push" | "last-order" | "day-of" | "thank-you" | "season-open" | "season-mid";
export type Entry = { date: string; momentId: string; moment: string; stage: Stage; format: "reel" | "post" | "carousel" | "story" | "whatsapp-status"; languages: LangCode[]; priority: number; approx: boolean; brief: string };
export type Plan = { moments: (Moment & { score: number; languages: LangCode[] })[]; entries: Entry[]; dropped: number; coverage: typeof COVERAGE };

export function relevance(m: Moment, b: Pick<BrandInput, "categories" | "regions">) {
  const cat = Math.max(0, ...b.categories.map((c) => m.fit[c] ?? 0));
  if (!cat) return 0;
  const regional = m.regions === ALL ? 1 : !b.regions?.length ? 0.5 : m.regions.some((r) => b.regions!.includes(r)) ? 1.25 : 0;
  return Math.round(cat * regional * (m.gifting ? 1.15 : 1) * 100) / 100;
}

export function languagesFor(m: Moment, regions: Region[] = []) {
  const where = m.regions === ALL ? regions : regions.filter((r) => (m.regions as Region[]).includes(r));
  const out = new Set<LangCode>(where.flatMap((r) => REGION_LANGUAGE[r]));
  if (!out.size) out.add("hi-Latn");
  out.add("en");
  return [...out];
}

const STAGES: { stage: Stage; at: (m: Moment, ship: number) => number; format: Entry["format"]; brief: (m: Moment, ship: number) => string; min: number }[] = [
  { stage: "tease", at: () => -21, format: "post", min: 2.5, brief: (m) => `Hint at your ${m.name} edit: a close-up of craft or colour, no prices yet.` },
  { stage: "launch", at: () => -14, format: "reel", min: 1, brief: (m) => `Launch the ${m.name} edit: the hero product in motion, the story behind it, a clear way to shop.` },
  { stage: "push", at: () => -7, format: "carousel", min: 2, brief: (m) => `Styling ideas for ${m.name}: how to wear or gift it, three looks or uses.` },
  { stage: "last-order", at: (m, ship) => -Math.max(1, ship), format: "story", min: 2, brief: (m, ship) => `Last day to order for delivery before ${m.name} (allow ${ship} days' shipping). Say the date plainly.` },
  { stage: "day-of", at: () => 0, format: "post", min: 1, brief: (m) => `A ${m.name} greeting in your customers' language. No hard sell.` },
  { stage: "thank-you", at: (m) => (m.end ? daysBetween(m.date, m.end) : 0) + 2, format: "whatsapp-status", min: 2.5, brief: (m) => `Thank customers who shopped for ${m.name}; share a customer photo or a behind-the-loom moment.` },
];

/** Builds a dated plan: the moments that matter to this brand, each with a lead-in, a last-order date and a greeting. */
export function plan(b: BrandInput, catalogue: Moment[] = [...MOMENTS, ...WEDDING_SEASONS]): Plan {
  if (!b.categories?.length) throw new Error("Choose at least one product category.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.from) || !/^\d{4}-\d{2}-\d{2}$/.test(b.to) || b.to < b.from) throw new Error("Choose a valid date range.");
  if (daysBetween(b.from, b.to) > 400) throw new Error("Plan at most about a year at a time.");
  const ship = Math.min(20, Math.max(1, b.shipDays ?? 5)), perDay = Math.min(3, Math.max(1, b.perDay ?? 2)), minFit = b.minFit ?? 1.5;
  const moments = catalogue
    .filter((m) => (b.weddings !== false || m.kind !== "season") && (m.end || m.date) >= b.from && m.date <= addDays(b.to, 21))
    .map((m) => ({ ...m, score: relevance(m, b), languages: languagesFor(m, b.regions) }))
    .filter((m) => m.score >= minFit)
    .sort((a, z) => a.date.localeCompare(z.date));
  let entries: Entry[] = [];
  for (const m of moments) {
    if (m.kind === "season") {
      const len = daysBetween(m.date, m.end!);
      for (const [stage, off, format, brief] of [["season-open", -10, "reel", `${m.name} opens: your bridal and guest edit, made for the muhurat dates ahead.`], ["season-mid", Math.round(len / 2), "carousel", `Mid-season: what to wear to each function (mehendi, haldi, sangeet, the wedding).`]] as const)
        entries.push({ date: addDays(m.date, off), momentId: m.id, moment: m.name, stage, format, languages: m.languages, priority: m.score * (stage === "season-open" ? 1.1 : 0.9), approx: true, brief });
      continue;
    }
    for (const s of STAGES) {
      if (m.score < s.min) continue; // small moments get a launch and a greeting, not six posts
      if (s.stage === "last-order" && !m.gifting) continue;
      entries.push({ date: addDays(m.date, s.at(m, ship)), momentId: m.id, moment: m.name, stage: s.stage, format: s.format, languages: m.languages, priority: Math.round(m.score * (s.stage === "launch" || s.stage === "day-of" ? 1.1 : 1) * 100) / 100, approx: !!m.approx, brief: s.brief(m, ship) });
    }
  }
  entries = entries.filter((e) => e.date >= b.from && e.date <= b.to);
  // at most `perDay` posts a day: keep the highest priority, never the greeting of a big festival
  const byDay = new Map<string, Entry[]>();
  for (const e of entries) byDay.set(e.date, [...(byDay.get(e.date) || []), e]);
  let dropped = 0; const kept: Entry[] = [];
  for (const [, list] of byDay) {
    list.sort((a, z) => Number(z.stage === "day-of") - Number(a.stage === "day-of") || z.priority - a.priority);
    kept.push(...list.slice(0, perDay)); dropped += Math.max(0, list.length - perDay);
  }
  kept.sort((a, z) => a.date.localeCompare(z.date) || z.priority - a.priority);
  return { moments, entries: kept, dropped, coverage: COVERAGE };
}

import { LANGUAGES } from "@/lib/lang";
import { confidence, LEVEL_NAMES, STAGE_NAMES } from "./core";
import { locked, type VentureState } from "./method";

/* The Venture Canvas: everything the founder has decided, on one printable page (Save as PDF from the browser), in the
   venture's language and script. Only locked artifacts appear: a canvas is a record of decisions, not of drafts. */

const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const li = (xs: any[] = []) => xs.filter(Boolean).length ? `<ul>${xs.filter(Boolean).map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "";
const sec = (title: string, body: string) => body.trim() ? `<section><h2>${esc(title)}</h2>${body}</section>` : "";

export function renderCanvas(s: VentureState, asOf = new Date()) {
  const L = LANGUAGES[s.venture.language];
  const card = locked(s, "idea_card"), em = locked(s, "empathy_map"), ps = locked(s, "problem_statement");
  const choice = locked(s, "concept_choice"), story = locked(s, "brand_story"), house = locked(s, "messaging_house");
  const ledger = s.assumptions.map((a) => ({ a, c: confidence(s.evidence.filter((e) => e.assumption_id === a.id)) }));
  const conv = s.interviews.filter((i) => i.answers.length).length;
  const parts = [
    sec("Idea", card ? `<p class="big">${esc(card.offer)}</p><dl><dt>Customer</dt><dd>${esc(card.customer)}</dd><dt>Problem</dt><dd>${esc(card.problem)}</dd>${card.why_now ? `<dt>Why now</dt><dd>${esc(card.why_now)}</dd>` : ""}</dl>` : ""),
    sec("What customers told us", em ? `<p class="muted">${conv} real conversation${conv === 1 ? "" : "s"}</p>${(em.needs || []).map((n: any) => `<div class="need"><b>${esc(n.need)}</b> <span class="muted">· ${esc(n.count)} said it</span>${(n.quotes || []).slice(0, 2).map((q: any) => `<blockquote>${esc(q.text)}${q.gloss ? `<br><span class="muted">${esc(q.gloss)}</span>` : ""}</blockquote>`).join("")}</div>`).join("")}` : ""),
    sec("The problem worth solving", ps ? `<p class="big">${esc(ps.pov)}</p><h3>How might we</h3>${li(ps.hmw)}<h3>Jobs to be done</h3>${li((ps.jobs || []).map((j: any) => `When ${j.situation}, I want to ${j.motivation}, so I can ${j.outcome}.`))}` : ""),
    sec("The concept", choice ? `<p class="big">${esc(choice.name)}: ${esc(choice.idea)}</p><p>${esc(choice.positioning)}</p><dl><dt>Price hypothesis</dt><dd>${esc(choice.price?.hypothesis_inr)} · ${esc(choice.price?.reasoning)}</dd><dt>Riskiest</dt><dd>${esc(choice.riskiest)}</dd><dt>Cheapest test</dt><dd>${esc(choice.cheapest_test)}</dd><dt>Why we chose it</dt><dd>${esc(choice.reason)}</dd></dl>` : ""),
    sec("Our story", story ? `<p class="big">${esc(story.one_liner)}</p><ol class="spine">${(story.spine || []).map((b: string) => `<li>${esc(b)}</li>`).join("")}</ol><dl><dt>The hero</dt><dd>${esc(story.hero?.who)}, who wants ${esc(story.hero?.wants)}</dd><dt>The problem</dt><dd>${esc(story.problem?.external)} · ${esc(story.problem?.internal)}</dd><dt>The plan</dt><dd>${esc((story.plan || []).join(" → "))}</dd><dt>Call to action</dt><dd>${esc(story.call_to_action)}</dd><dt>Moral</dt><dd>${esc(story.moral)}</dd><dt>Rasa</dt><dd>${esc(story.rasa?.name)}${story.rasa?.why ? ` · ${esc(story.rasa.why)}` : ""}</dd></dl>${story.origin_story ? `<h3>How it began</h3><p>${esc(story.origin_story)}</p>` : ""}<h3>Taglines</h3>${li(story.taglines)}` : ""),
    sec("Messaging house", house ? `<p class="big">${esc(house.umbrella)}</p><div class="pillars">${(house.pillars || []).map((p: any) => `<div><b>${esc(p.pillar)}</b>${li(p.proof)}</div>`).join("")}</div><p class="muted">Voice: ${(house.voice || []).map((v: any) => `${esc(v.is)}, not ${esc(v.not)}`).join(" · ")}</p>` : ""),
    sec("Evidence Ledger", ledger.length ? `<table><thead><tr><th>Assumption</th><th>Impact</th><th>Strongest evidence</th><th>Verdict</th></tr></thead><tbody>${ledger.map(({ a, c }) => `<tr><td>${esc(a.claim)}</td><td>${a.impact}/5</td><td>${esc(LEVEL_NAMES[c.level])} (${c.sources} real)</td><td>${esc(c.verdict.replace("_", " "))}</td></tr>`).join("")}</tbody></table>` : ""),
  ];
  return `<!DOCTYPE html><html lang="${esc(L.code === "hi-Latn" ? "hi-Latn" : L.code)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(s.venture.name)} · Venture Canvas</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=${encodeURIComponent(L.fonts.sans)}:wght@400;600;700&family=Inter:wght@400;600;700&display=swap" rel="stylesheet">
<style>
:root{--ink:#111113;--muted:#6b6b70;--line:#e4e3de;--accent:#3f6b00;--paper:#fbfaf6}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:15px/1.55 "${esc(L.fonts.sans)}",Inter,system-ui,sans-serif}
main{max-width:860px;margin:0 auto;padding:48px 28px}header{border-bottom:2px solid var(--ink);padding-bottom:16px;margin-bottom:8px}
h1{font-size:34px;line-height:1.15;margin:0}header p{margin:6px 0 0;color:var(--muted)}h2{font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:var(--accent);margin:0 0 10px}
h3{font-size:14px;margin:18px 0 6px}section{padding:22px 0;border-bottom:1px solid var(--line);break-inside:avoid}.big{font-size:19px;font-weight:600;margin:0 0 12px}
dl{display:grid;grid-template-columns:150px 1fr;gap:6px 16px;margin:0}dt{color:var(--muted)}dd{margin:0}blockquote{margin:8px 0 8px 0;padding:6px 12px;border-left:3px solid var(--line)}
.muted{color:var(--muted)}.need{margin:12px 0}.pillars{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:16px}ul{margin:6px 0;padding-left:20px}
.spine li{margin:4px 0}table{width:100%;border-collapse:collapse;font-size:13.5px}th,td{text-align:left;padding:8px 6px;border-bottom:1px solid var(--line);vertical-align:top}th{color:var(--muted);font-weight:600}
footer{padding-top:18px;color:var(--muted);font-size:12.5px}@media print{body{background:#fff}main{padding:0}a{color:inherit}}
</style></head><body><main><header><h1>${esc(s.venture.name)}</h1><p>Venture Canvas · stage ${esc(STAGE_NAMES[s.venture.stage])} · ${esc(L.name)} · ${asOf.toISOString().slice(0, 10)}</p></header>
${parts.join("\n") || `<section><p>Nothing has been approved yet. Lock your idea card to start the canvas.</p></section>`}
<footer>Made with Kathavi. Only decisions the founder approved appear here; every claim is tagged with the strongest evidence behind it.</footer></main></body></html>`;
}

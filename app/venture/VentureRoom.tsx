"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/* The Venture Room: one home per idea. "This week" says the one thing to do next; the journey runs Spark → Empathise →
   Define → Ideate → Story, each stage closing only when its exit test passes. Every draft can be edited, argued with by
   the critic, and approved with a reason. */

const LANGS: [string, string][] = [["en", "English"], ["hi-Latn", "Hinglish"], ["hi", "हिन्दी Hindi"], ["mr", "मराठी Marathi"], ["ta", "தமிழ் Tamil"], ["te", "తెలుగు Telugu"], ["bn", "বাংলা Bengali"], ["or", "ଓଡ଼ିଆ Odia"], ["kn", "ಕನ್ನಡ Kannada"], ["gu", "ગુજરાતી Gujarati"]];
const LATER = ["Prototype", "Test", "Roadmap", "Run"];
const VERDICT: Record<string, string> = { untested: "Untested", leaning_yes: "Leaning yes", supported: "Supported", leaning_no: "Leaning no", contradicted: "Contradicted", mixed: "Mixed" };
const LABELS: Record<string, string> = { idea_card: "Idea card", interview_guide: "Interview guide", empathy_map: "Empathy map", problem_statement: "Problem statement", concepts: "Concepts", concept_choice: "Chosen concept", brand_story: "Brand story", messaging_house: "Messaging house" };

async function api(path: string, init: Omit<RequestInit, "body"> & { body?: any } = {}) {
  const r = await fetch(path, { ...init, headers: { "content-type": "application/json", ...(init.headers || {}) }, body: init.body && typeof init.body !== "string" ? JSON.stringify(init.body) : init.body });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { location.href = "/login?next=/venture"; throw new Error("Sign in to continue."); }
  if (!r.ok) throw Object.assign(new Error(j.error || `Something went wrong (${r.status})`), { code: j.code, detail: j.detail });
  return j;
}
const human = (k: string) => k.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/* ---------- a generic, editable view of any artifact ---------- */
function Value({ v, path = [], edit, onEdit }: { v: any; path?: (string | number)[]; edit?: boolean; onEdit?: (p: (string | number)[], val: any) => void }) {
  if (v == null || v === "") return <span className="vr-empty">—</span>;
  if (typeof v === "string") return edit ? <textarea className="vr-in" defaultValue={v} rows={Math.min(6, Math.max(1, Math.ceil(v.length / 70)))} onChange={(e) => onEdit!(path, e.target.value)} /> : <span>{v}</span>;
  if (typeof v === "number" || typeof v === "boolean") return <span>{String(v)}</span>;
  if (Array.isArray(v)) {
    if (v.every((x) => typeof x === "string")) return edit
      ? <textarea className="vr-in" defaultValue={v.join("\n")} rows={Math.max(2, v.length + 1)} onChange={(e) => onEdit!(path, e.target.value.split("\n").map((s) => s.trim()).filter(Boolean))} />
      : <ul>{v.map((x, i) => <li key={i}>{x}</li>)}</ul>;
    if (!edit) { const short = v.map(compact); if (short.every(Boolean)) return <ol className="vr-items">{short.map((x, i) => <li key={i}>{x}</li>)}</ol>; }
    return <ol className="vr-items">{v.map((x, i) => <li key={i}><Value v={x} path={[...path, i]} edit={edit} onEdit={onEdit} /></li>)}</ol>;
  }
  return <dl className="vr-dl">{Object.entries(v).filter(([k]) => !["language", "from", "of", "kind"].includes(k)).map(([k, x]) => <div key={k}><dt>{human(k)}</dt><dd><Value v={x} path={[...path, k]} edit={edit} onEdit={onEdit} /></dd></div>)}</dl>;
}
/** One line for the common shapes (an assumption, a question, a need, a job, a pillar, a voice pair, a quote). */
function compact(x: any): React.ReactNode | null {
  if (!x || typeof x !== "object" || Array.isArray(x)) return null;
  if (x.claim) return <>{x.claim} <span className="vr-tag">{x.category}{x.impact ? ` · impact ${x.impact}/5` : ""}{x.direction ? ` · ${x.direction}` : ""}{x.evidence_now ? ` · ${x.evidence_now}` : ""}</span></>;
  if (x.q) return <>{x.q}{x.why ? <span className="vr-tag">tests: {x.why}</span> : null}{x.story_check ? <span className="vr-tag">story check</span> : null}</>;
  if (x.need) return <><b>{x.need}</b> <span className="vr-tag">{x.count} said it</span>{(x.quotes || []).map((q: any, i: number) => <blockquote key={i}>{q.text}{q.gloss ? <><br /><span className="vr-muted">{q.gloss}</span></> : null} <span className="vr-tag">{q.who}</span></blockquote>)}</>;
  if (x.situation) return <>When {x.situation}, I want to {x.motivation}, so I can {x.outcome}.</>;
  if (x.pillar) return <><b>{x.pillar}</b>{x.proof?.length ? <ul>{x.proof.map((p: string, i: number) => <li key={i}>{p}</li>)}</ul> : null}</>;
  if (x.is) return <>{x.is}, not {x.not}</>;
  if (x.text && x.who) return <>&ldquo;{x.text}&rdquo; <span className="vr-tag">{x.who}</span></>;
  return null;
}
const setIn = (o: any, p: (string | number)[], val: any): any => { if (!p.length) return val; const c = Array.isArray(o) ? [...o] : { ...o }; c[p[0] as any] = setIn(o?.[p[0] as any], p.slice(1), val); return c; };

export default function VentureRoom() {
  const [list, setList] = useState<any[]>([]); const [unused, setUnused] = useState(0);
  const [id, setId] = useState<string | null>(null); const [v, setV] = useState<any>(null);
  const [busy, setBusy] = useState<string | null>(null); const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [tab, setTab] = useState<string>("journey"); const [stage, setStage] = useState<string | null>(null);

  const say = (text: string, bad = false) => { setMsg({ text, bad }); if (!bad) setTimeout(() => setMsg(null), 4000); };
  const loadList = useCallback(async () => { const j = await api("/api/ventures"); setList(j.ventures); setUnused(j.unusedPasses); if (!id && j.ventures[0]) setId(j.ventures[0].id); }, [id]);
  const seen = useRef<string>("");
  const load = useCallback(async (vid = id) => {
    if (!vid) return; const j = await api(`/api/ventures/${vid}`); setV(j);
    // follow the founder to a new stage when they move on; otherwise keep the stage they are looking at
    const key = vid + ":" + j.venture.stage; if (seen.current !== key) { seen.current = key; setStage(j.venture.stage); }
  }, [id]);
  useEffect(() => { loadList().catch((e) => say(e.message, true)); }, []); // eslint-disable-line
  useEffect(() => { if (id) load(id).catch((e) => say(e.message, true)); }, [id]); // eslint-disable-line

  const act = async (label: string, fn: () => Promise<any>, ok?: string) => {
    setBusy(label); setMsg(null);
    try { const r = await fn(); await load(); await loadList(); if (ok) say(ok); return r; }
    catch (e: any) { say(e.message + (e.code === "upgrade" || e.code === "cost_cap" ? " Open Billing in the studio to buy an Idea Pass." : ""), true); }
    finally { setBusy(null); }
  };

  if (!list.length && !id) return <Shell><NewVenture onMade={async (vid) => { await loadList(); setId(vid); }} say={say} first /><Toast msg={msg} /></Shell>;
  return (
    <Shell>
      <aside className="vr-rail">
        <a className="vr-logo" href="/studio/index.html">katha<i>vi</i></a>
        <p className="vr-eyebrow">Your ventures</p>
        {list.map((x) => <button key={x.id} className={"vr-ven" + (x.id === id ? " on" : "")} onClick={() => { setId(x.id); setTab("journey"); }}><b>{x.name}</b><span>{x.stageName}{x.status !== "active" ? ` · ${x.status}` : ""}{x.pass ? " · Idea Pass" : ""}</span></button>)}
        <NewVenture onMade={async (vid) => { await loadList(); setId(vid); }} say={say} />
        {unused > 0 && <p className="vr-note">{unused} unused Idea Pass{unused > 1 ? "es" : ""}</p>}
        <a className="vr-back" href="/studio/index.html">Content studio →</a>
      </aside>
      <main className="vr-main">
        {!v ? <p className="vr-muted">Loading…</p> : <>
          <header className="vr-head">
            <div><p className="vr-eyebrow">Venture · {v.venture.stageName}</p><h1>{v.venture.name}</h1></div>
            <div className="vr-plan"><span>{v.plan.label}</span><Meter spent={v.plan.spentInr} cap={v.plan.capInr} />
              {!v.plan.pass && v.plan.label.startsWith("Spark") && <button className="vr-btn ghost" disabled={!!busy} onClick={() => act("pass", () => api(`/api/ventures/${id}/pass`, { method: "POST" }), "Idea Pass attached: every stage is open for 45 days.")}>Use an Idea Pass</button>}
            </div>
          </header>

          <section className="vr-week">
            <p className="vr-eyebrow">This week</p>
            <h2>{v.next.label}</h2>
            <NextButton v={v} busy={busy} act={act} id={id!} go={(s: string) => { setTab(s === "interviews" ? "interviews" : s === "evidence" ? "ledger" : "journey"); setStage(v.venture.stage); }} />
          </section>

          <nav className="vr-journey" aria-label="Journey">
            {v.journey.map((j: any, i: number) => <button key={j.stage} className={"vr-stage" + (j.stage === stage && tab === "journey" ? " on" : "") + (j.exit.passed ? " done" : "") + (!j.allowed ? " locked" : "")} onClick={() => { setStage(j.stage); setTab("journey"); }}><span>{i + 1}</span>{j.name}</button>)}
            {LATER.map((n, i) => <span key={n} className="vr-stage later" title="Arrives in a later release"><span>{i + 6}</span>{n}</span>)}
          </nav>
          <div className="vr-tabs">{[["journey", "Stage"], ["interviews", `Conversations (${v.conversations})`], ["ledger", `Evidence Ledger (${v.ledger.length})`], ["decisions", "Decisions"]].map(([k, n]) => <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{n}</button>)}
            <a className="vr-btn ghost" href={`/api/ventures/${id}/canvas`} target="_blank" rel="noopener">Venture Canvas</a></div>

          {tab === "journey" && stage && <StagePanel v={v} id={id!} stage={stage} busy={busy} act={act} />}
          {tab === "interviews" && <Interviews v={v} id={id!} busy={busy} act={act} say={say} />}
          {tab === "ledger" && <Ledger v={v} id={id!} busy={busy} act={act} />}
          {tab === "decisions" && <Decisions v={v} />}
        </>}
      </main>
      <Toast msg={msg} />
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) { return <div className="vr">{children}</div>; }
function Toast({ msg }: { msg: { text: string; bad?: boolean } | null }) { return msg ? <div role="status" className={"vr-toast" + (msg.bad ? " bad" : "")}>{msg.text}</div> : null; }
function Meter({ spent, cap }: { spent: number; cap: number }) { const pct = Math.min(100, Math.round((spent / cap) * 100)); return <span className="vr-meter" title={`AI spend ₹${spent.toFixed(2)} of ₹${cap} for this plan`}><i style={{ width: pct + "%" }} /><em>AI budget {pct}% used</em></span>; }

function NewVenture({ onMade, say, first }: { onMade: (id: string) => void; say: (t: string, b?: boolean) => void; first?: boolean }) {
  const [open, setOpen] = useState(!!first); const [name, setName] = useState(""); const [lang, setLang] = useState("en"); const [busy, setBusy] = useState(false);
  if (!open) return <button className="vr-btn ghost wide" onClick={() => setOpen(true)}>+ New idea</button>;
  return <form className={first ? "vr-first" : "vr-new"} onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { const j = await api("/api/ventures", { method: "POST", body: { name, language: lang } }); setOpen(false); setName(""); onMade(j.venture.id); } catch (err: any) { say(err.message, true); } finally { setBusy(false); } }}>
    {first && <><p className="vr-eyebrow">Kathavi · Venture Room</p><h1>Turn an idea into a story customers buy.</h1><p className="vr-muted">Talk to real customers, define the problem, choose a concept and write a true brand story. Every step backed by evidence.</p></>}
    <label>Working name<input className="vr-in" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Handloom for first jobs" /></label>
    <label>Work in<select className="vr-in" value={lang} onChange={(e) => setLang(e.target.value)}>{LANGS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></label>
    <button className="vr-btn" disabled={busy}>{busy ? "Creating…" : "Start"}</button>
  </form>;
}

function NextButton({ v, busy, act, id, go }: any) {
  const n = v.next;
  if (n.action === "advance") return <button className="vr-btn" disabled={!!busy} onClick={() => act("advance", () => api(`/api/ventures/${id}/advance`, { method: "POST" }), "On to the next stage.")}>Next stage →</button>;
  if (n.action === "canvas") return <a className="vr-btn" href={`/api/ventures/${id}/canvas`} target="_blank" rel="noopener">Open the Venture Canvas →</a>;
  if (n.action) return <button className="vr-btn" onClick={() => go(n.action)}>Go →</button>;
  return <button className="vr-btn" onClick={() => go("journey")}>Open the stage →</button>;
}

/* ---------- one stage ---------- */
const INPUTS: Record<string, [string, string, string][]> = {
  idea_card: [["idea", "Your idea, in your own words", "What do you want to make or sell, for whom, and why?"], ["context", "Anything else (optional)", "Your experience, suppliers, what you have tried"]],
  interview_guide: [["focus", "What do you most want to learn? (optional)", "e.g. how they buy sarees for office today"]],
  concepts: [["constraints", "Constraints (optional)", "Budget, time, skills, what you will not do"]],
  brand_story: [["origin", "How did this begin for you? (optional, but it makes the story true)", "The moment, the person, the place"], ["tone", "Tone you want (optional)", "e.g. warm, proud, quietly luxurious"]],
};

function StagePanel({ v, id, stage, busy, act }: any) {
  const j = v.journey.find((x: any) => x.stage === stage);
  const behind = v.journey.findIndex((x: any) => x.stage === stage) > v.journey.findIndex((x: any) => x.stage === v.venture.stage);
  return <section className="vr-panel">
    <div className="vr-panel-head"><h2>{j.name}</h2>
      <ul className="vr-exit">{j.exit.checks.map((c: any) => <li key={c.label} className={c.ok ? "ok" : ""}>{c.ok ? "✓" : "○"} {c.label}{c.detail ? <span> · {c.detail}</span> : null}</li>)}</ul></div>
    {!j.allowed && <p className="vr-note">Your plan does not include this stage. An Idea Pass (₹1,999, one idea, 45 days) unlocks every stage.</p>}
    {behind && <p className="vr-note">Finish {v.venture.stageName} first; this stage opens when its exit test passes.</p>}
    {j.steps.map((s: any) => <Step key={s.key} v={v} id={id} step={s} busy={busy} act={act} disabled={!j.allowed || behind} />)}
    {stage === "ideate" && <ChooseConcept v={v} id={id} busy={busy} act={act} />}
  </section>;
}

function Step({ v, id, step, busy, act, disabled }: any) {
  const a = v.artifacts[step.key] || {}; const draft = a.draft, done = a.locked;
  const [inp, setInp] = useState<Record<string, string>>({}); const [lang, setLang] = useState(v.venture.language);
  const show = draft || done;
  return <article className="vr-step">
    <header><h3>{step.title}</h3><p className="vr-method">Method: {step.method}</p></header>
    {done && !draft && <Artifact a={done} v={v} id={id} busy={busy} act={act} />}
    {draft && <Artifact a={draft} v={v} id={id} busy={busy} act={act} />}
    {!disabled && <details className="vr-gen" open={!show}>
      <summary>{show ? "Draft again" : "Draft it with Kathavi"}</summary>
      {(INPUTS[step.key] || []).map(([k, label, ph]) => <label key={k}>{label}<textarea className="vr-in" rows={k === "idea" || k === "origin" ? 4 : 2} placeholder={ph} value={inp[k] || ""} onChange={(e) => setInp({ ...inp, [k]: e.target.value })} /></label>)}
      {step.key === "interview_guide" && <label>Your customers speak<select className="vr-in" value={lang} onChange={(e) => setLang(e.target.value)}>{LANGS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></label>}
      <button className="vr-btn" disabled={!!busy || (step.key === "idea_card" && (inp.idea || "").trim().length < 15)} onClick={() => act("step:" + step.key, () => api(`/api/ventures/${id}/step`, { method: "POST", body: { step: step.key, input: { ...inp, ...(step.key === "interview_guide" ? { language: lang } : {}) } } }), "Draft ready. Read it, then hear the critic.")}>
        {busy === "step:" + step.key ? "Thinking… (up to 30 seconds)" : show ? "Draft a new version" : "Draft it"}</button>
    </details>}
  </article>;
}

function Artifact({ a, v, id, busy, act }: any) {
  const [edit, setEdit] = useState(false); const [val, setVal] = useState<any>(a.value); const [reason, setReason] = useState("");
  useEffect(() => { setVal(a.value); setEdit(false); }, [a.id]); // eslint-disable-line
  const crit = useMemo(() => v.critiques.filter((c: any) => c.of === a.id).pop(), [v.critiques, a.id]);
  const big = ["idea_card", "problem_statement", "concept_choice", "brand_story"].includes(a.kind);
  const locked = a.status === "locked";
  return <div className={"vr-art" + (locked ? " locked" : "")}>
    <p className="vr-eyebrow">{locked ? "Approved" : "Draft"} · version {a.version}</p>
    <Value v={edit ? val : a.value} edit={edit} onEdit={(p, x) => setVal((o: any) => setIn(o, p, x))} />
    {!locked && <div className="vr-actions">
      <button className="vr-btn ghost" onClick={() => setEdit(!edit)}>{edit ? "Stop editing" : "Edit"}</button>
      <button className="vr-btn ghost" disabled={!!busy} onClick={() => act("critic:" + a.id, () => api(`/api/ventures/${id}/critic`, { method: "POST", body: { artifactId: a.id } }))}>{busy === "critic:" + a.id ? "The critic is reading…" : crit ? "Ask the critic again" : "Hear the critic"}</button>
    </div>}
    {crit && <aside className={"vr-critic r-" + crit.risk}><p className="vr-eyebrow">The critic · risk {crit.risk}</p><p><b>{crit.objection}</b></p><p>What would change my mind: {crit.would_change_my_mind}</p>{crit.missing_evidence?.length ? <p className="vr-muted">Missing evidence: {crit.missing_evidence.join("; ")}</p> : null}</aside>}
    {!locked && <div className="vr-lock">
      <textarea className="vr-in" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={big ? "Why are you going ahead? (required for this decision)" : "Note for your decision log (optional)"} />
      <button className="vr-btn" disabled={!!busy || (big && (!crit || reason.trim().length < 10))} title={big && !crit ? "Hear the critic first" : ""}
        onClick={() => act("lock:" + a.id, () => api(`/api/ventures/${id}/lock`, { method: "POST", body: { artifactId: a.id, reason, ...(edit ? { edited: val } : {}) } }), "Approved and added to your decision log.")}>Approve{edit ? " my edit" : ""}</button>
      {big && (!crit || reason.trim().length < 10) && <p className="vr-hint">{!crit ? "This is a big decision: hear the critic first, then say why you are going ahead." : `Say why you are going ahead, in a sentence (${Math.max(0, 10 - reason.trim().length)} more character${10 - reason.trim().length === 1 ? "" : "s"}).`}</p>}
    </div>}
  </div>;
}

function ChooseConcept({ v, id, busy, act }: any) {
  const cs = v.artifacts.concepts?.draft || v.artifacts.concepts?.locked; const choice = v.artifacts.concept_choice;
  const [reason, setReason] = useState("");
  if (!cs) return null;
  return <article className="vr-step"><header><h3>Choose one concept</h3><p className="vr-method">Say why. The critic will argue against your choice before you lock it.</p></header>
    {choice?.draft && <Artifact a={choice.draft} v={v} id={id} busy={busy} act={act} />}
    {choice?.locked && !choice?.draft && <Artifact a={choice.locked} v={v} id={id} busy={busy} act={act} />}
    {!choice?.locked && <div className="vr-concepts">{cs.value.concepts.map((c: any) => <div key={c.name} className="vr-concept"><h4>{c.name}</h4><p>{c.idea}</p><p className="vr-muted">{c.positioning}</p><p>₹ {c.price?.hypothesis_inr}</p>
      <button className="vr-btn ghost" disabled={!!busy || reason.trim().length < 10} onClick={() => act("choose", () => api(`/api/ventures/${id}/choose`, { method: "POST", body: { conceptsId: cs.id, name: c.name, reason } }), "Chosen. Now hear the critic, then approve.")}>Choose {c.name}</button></div>)}
      <textarea className="vr-in" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why this one? (at least a sentence)" /></div>}
  </article>;
}

/* ---------- interviews ---------- */
function Interviews({ v, id, busy, act, say }: any) {
  const guides = (v.artifacts.interview_guide?.locked ? [v.artifacts.interview_guide.locked] : []);
  const [lang, setLang] = useState(guides[0]?.value?.language || v.venture.language); const [label, setLabel] = useState(""); const [phone, setPhone] = useState(""); const [made, setMade] = useState<any>(null);
  return <section className="vr-panel">
    <div className="vr-panel-head"><h2>Interviews</h2><p className="vr-muted">{v.conversations} real conversation{v.conversations === 1 ? "" : "s"} · your plan includes {v.plan.interviews} per idea. Respondents answer by voice note or text; voice is turned into text and deleted.</p></div>
    {!guides.length ? <p className="vr-note">Approve an interview guide in Empathise first.</p> :
      <form className="vr-row" onSubmit={async (e) => { e.preventDefault(); const r = await act("invite", () => api(`/api/ventures/${id}/interviews`, { method: "POST", body: { language: lang, label, phone } })); if (r) { setMade(r); setLabel(""); setPhone(""); } }}>
        <label>Who (a label, not their full name)<input className="vr-in" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Teacher, Pune" maxLength={60} /></label>
        <label>Their WhatsApp (optional)<input className="vr-in" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91…" inputMode="tel" /></label>
        <label>Language<select className="vr-in" value={lang} onChange={(e) => setLang(e.target.value)}>{LANGS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></label>
        <button className="vr-btn" disabled={!!busy}>Make a link</button>
      </form>}
    {made && <div className="vr-made"><p>Link for <b>{made.label}</b>:</p><code>{made.link}</code><div className="vr-actions"><a className="vr-btn" href={made.whatsapp} target="_blank" rel="noopener">Send on WhatsApp</a><button className="vr-btn ghost" onClick={() => { navigator.clipboard?.writeText(made.text); say("Message copied."); }}>Copy message</button></div></div>}
    <div className="vr-ivs">{v.interviews.map((i: any) => <details key={i.id} className="vr-iv"><summary><b>{i.label}</b> · {i.language} · {i.status} · {i.answers.length} answer{i.answers.length === 1 ? "" : "s"}</summary>
      {i.answers.length ? <ol>{i.answers.map((a: any, k: number) => <li key={k}><span className="vr-eyebrow">Q{a.question + 1} · {a.kind}</span> {a.transcript}</li>)}</ol> : <p className="vr-muted">No answers yet.</p>}</details>)}</div>
  </section>;
}

/* ---------- Evidence Ledger ---------- */
function Ledger({ v, id, busy, act }: any) {
  const [f, setF] = useState<any>({ level: "conversation", direction: "supports", strength: 2 });
  return <section className="vr-panel">
    <div className="vr-panel-head"><h2>Evidence Ledger</h2><p className="vr-muted">Every belief your idea rests on, and the strongest evidence for or against it. Synthetic answers sharpen questions; only real conversations, behaviour and sales count toward a go decision.</p></div>
    {v.riskiest.length > 0 && <div className="vr-risk"><p className="vr-eyebrow">Riskiest right now</p><ol>{v.riskiest.map((r: any) => <li key={r.id}>{r.claim} <span className="vr-muted">· impact {r.impact}/5 · {VERDICT[r.verdict]}</span></li>)}</ol></div>}
    <table className="vr-table"><thead><tr><th>Assumption</th><th>Impact</th><th>Strongest evidence</th><th>Verdict</th></tr></thead>
      <tbody>{v.ledger.map((a: any) => <tr key={a.id}><td>{a.claim}<span className="vr-cat">{a.category}</span>{a.evidence.length ? <details><summary>{a.evidence.length} piece{a.evidence.length > 1 ? "s" : ""} of evidence</summary><ul>{a.evidence.map((e: any) => <li key={e.id}>{e.levelName} · {e.direction}: {e.note}</li>)}</ul></details> : null}</td><td>{a.impact}/5</td><td>{a.evidence.length ? `${a.confidence.level} (${a.confidence.sources} real)` : "—"}</td><td><span className={"vr-v " + a.confidence.verdict}>{VERDICT[a.confidence.verdict]}</span></td></tr>)}</tbody></table>
    {v.ledger.length > 0 && <form className="vr-row" onSubmit={async (e) => { e.preventDefault(); const r = await act("evidence", () => api(`/api/ventures/${id}/evidence`, { method: "POST", body: { ...f } }), "Logged."); if (r) setF({ ...f, note: "", person: "" }); }}>
      <label>Assumption<select className="vr-in" required value={f.assumptionId || ""} onChange={(e) => setF({ ...f, assumptionId: e.target.value })}><option value="">Choose…</option>{v.ledger.map((a: any) => <option key={a.id} value={a.id}>{a.claim.slice(0, 90)}</option>)}</select></label>
      <label>Kind<select className="vr-in" value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })}><option value="conversation">A real conversation</option><option value="desk">Desk research</option><option value="synthetic">Synthetic panel</option></select></label>
      {f.level === "conversation" && <label>Who (label)<input className="vr-in" required value={f.person || ""} onChange={(e) => setF({ ...f, person: e.target.value })} placeholder="e.g. Shop owner, Baner" /></label>}
      <label>It<select className="vr-in" value={f.direction} onChange={(e) => setF({ ...f, direction: e.target.value })}><option value="supports">supports it</option><option value="contradicts">contradicts it</option><option value="mixed">is mixed</option></select></label>
      <label className="grow">What you heard or found<textarea className="vr-in" required minLength={10} rows={2} value={f.note || ""} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      <button className="vr-btn" disabled={!!busy}>Log evidence</button>
    </form>}
  </section>;
}

function Decisions({ v }: any) {
  return <section className="vr-panel"><div className="vr-panel-head"><h2>Decision log</h2><p className="vr-muted">Every approval, with the critic's case against it and your reason.</p></div>
    {!v.decisions.length ? <p className="vr-muted">No decisions yet.</p> : <ol className="vr-decisions">{[...v.decisions].reverse().map((d: any) => <li key={d.id}><p className="vr-eyebrow">{new Date(d.created_at).toLocaleDateString("en-IN")} · {d.stage} · {d.verdict}</p><b>{LABELS[d.body?.kind] || d.body?.kind}</b>{d.body?.reason ? <p>Why: {d.body.reason}</p> : null}{d.body?.critic?.objection ? <p className="vr-muted">Critic: {d.body.critic.objection}</p> : null}</li>)}</ol>}
  </section>;
}

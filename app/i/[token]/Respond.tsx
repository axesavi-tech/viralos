"use client";
import { useEffect, useRef, useState } from "react";

/* The respondent's page, opened from WhatsApp on a phone. One question at a time; hold to record a voice note (up to 30
   seconds, stops by itself), or type. The voice is turned into text on the server and deleted. */
const MAX = 30;
export default function Respond({ token }: { token: string }) {
  const [d, setD] = useState<any>(null); const [err, setErr] = useState(""); const [q, setQ] = useState(0);
  const [rec, setRec] = useState(false); const [secs, setSecs] = useState(0); const [sending, setSending] = useState(false);
  const [heard, setHeard] = useState<string[]>([]); const [text, setText] = useState(""); const [finished, setFinished] = useState(false);
  const mr = useRef<MediaRecorder | null>(null); const holding = useRef(false); const chunks = useRef<Blob[]>([]); const t0 = useRef(0); const timer = useRef<any>(null);
  const url = `/api/interview/${encodeURIComponent(token)}`;

  useEffect(() => { fetch(url).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); setD(j); setFinished(j.done); const a = new Set<number>(j.answered || []); let i = 0; while (a.has(i) && i < j.questions.length - 1) i++; setQ(i); }).catch((e) => setErr(e.message || "This link does not work.")); }, [url]);
  const post = async (body: any) => { const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "Please try again."); return j; };

  async function start() {
    setErr("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // let go before the microphone was ready (or the permission prompt took a while): don't record at all
      if (!holding.current) { stream.getTracks().forEach((t) => t.stop()); setErr("Hold the button while you speak."); return; }
      const type = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"].find((t) => (window as any).MediaRecorder?.isTypeSupported?.(t)) || "";
      const m = new MediaRecorder(stream, type ? { mimeType: type } : undefined); chunks.current = [];
      m.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      m.onstop = () => { stream.getTracks().forEach((t) => t.stop()); send(new Blob(chunks.current, { type: m.mimeType || "audio/webm" }), (Date.now() - t0.current) / 1000); };
      mr.current = m; t0.current = Date.now(); m.start(); setRec(true); setSecs(0);
      timer.current = setInterval(() => { const s = (Date.now() - t0.current) / 1000; setSecs(s); if (s >= MAX) stop(); }, 200);
    } catch { setErr("Allow the microphone to record, or type your answer below."); }
  }
  function stop() { clearInterval(timer.current); if (mr.current?.state === "recording") mr.current.stop(); setRec(false); }
  async function send(blob: Blob, seconds: number) {
    if (seconds < 1) { setErr("Hold the button while you speak."); return; }
    setSending(true);
    try { const f = new FormData(); f.append("audio", blob, "answer"); f.append("question", String(q)); f.append("seconds", String(Math.min(MAX, seconds).toFixed(1)));
      const r = await fetch(url, { method: "POST", body: f }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "Please try again.");
      setHeard((h) => [...h, j.transcript]); }
    catch (e: any) { setErr(e.message); } finally { setSending(false); }
  }
  async function sendText() { if (text.trim().length < 2) return; setSending(true); try { await post({ action: "text", question: q, text }); setHeard((h) => [...h, text.trim()]); setText(""); } catch (e: any) { setErr(e.message); } finally { setSending(false); } }
  async function next() { setHeard([]); setErr(""); if (q < d.questions.length - 1) setQ(q + 1); else { try { await post({ action: "finish" }); } catch {} setFinished(true); } }

  if (err && !d) return <main className="rs"><p className="rs-err">{err}</p></main>;
  if (!d) return <main className="rs"><p className="rs-muted">…</p></main>;
  const u = d.ui;
  if (finished) return <main className="rs" lang={d.language}><h1>{u.thanks}</h1>{d.closing && <p>{d.closing}</p>}</main>;
  if (!d.consented) return <main className="rs" lang={d.language}><p className="rs-tag">{d.venture}</p><h1>{d.intro}</h1><p>{u.consent}</p><button className="rs-btn" onClick={async () => { try { await post({ action: "consent" }); setD({ ...d, consented: true }); } catch (e: any) { setErr(e.message); } }}>{u.agree}</button>{err && <p className="rs-err">{err}</p>}</main>;
  return <main className="rs" lang={d.language}>
    <p className="rs-tag">{q + 1} / {d.questions.length}</p>
    <h1>{d.questions[q]}</h1>
    <button className={"rs-mic" + (rec ? " on" : "")} disabled={sending} onPointerDown={(e) => { e.preventDefault(); holding.current = true; if (!rec) start(); }} onPointerUp={() => { holding.current = false; if (rec) stop(); }} onPointerLeave={() => { holding.current = false; if (rec) stop(); }} onContextMenu={(e) => e.preventDefault()} aria-label={rec ? u.stop : u.record}>
      <span>{rec ? `${Math.ceil(MAX - secs)}s` : "●"}</span></button>
    <p className="rs-muted">{sending ? "…" : rec ? u.stop : u.record}</p>
    {heard.map((h, i) => <blockquote key={i}>{h}</blockquote>)}
    <details className="rs-type"><summary>{u.type}</summary><textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} maxLength={1500} /><button className="rs-btn ghost" disabled={sending} onClick={sendText}>{u.send}</button></details>
    {err && <p className="rs-err">{err}</p>}
    <button className="rs-btn" disabled={sending || rec || !heard.length} onClick={next}>{q < d.questions.length - 1 ? u.next : u.done}</button>
    <p className="rs-fine">{u.privacy}</p>
  </main>;
}

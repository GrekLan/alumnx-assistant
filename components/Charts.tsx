"use client";

import { useState } from "react";

const MOOD = [
  { key: "happy", label: "Happy", icon: "😊", color: "var(--good)" },
  { key: "neutral", label: "Neutral", icon: "😐", color: "var(--mid)" },
  { key: "not_happy", label: "Not happy", icon: "🙁", color: "var(--bad)" },
];

export function Bars({ rows }: { rows: { label: string; n: number }[] }) {
  const total = rows.reduce((sum, r) => sum + r.n, 0);
  const max = Math.max(...rows.map((r) => r.n), 1);
  if (!total) return <p className="empty">No questions yet.</p>;
  return <ul className="bars">{rows.map((r) => (
    <li key={r.label} title={`${r.label}: ${r.n} of ${total}`}><span>{r.label}</span><i><b style={{ width: `${(r.n / max) * 100}%` }} /></i><em>{r.n} ({Math.round((r.n / total) * 100)}%)</em></li>))}</ul>;
}

/** One bar per source, so human ratings and AI estimates are never mixed. */
export function Sentiment({ rows }: { rows: { mood: string; source: string; n: number }[] }) {
  const count = (source: string | null, mood: string) => rows.filter((r) => r.mood === mood && (!source || r.source === source)).reduce((sum, r) => sum + r.n, 0);
  return <div className="moods">
    {[{ source: null, name: "All replies" }, { source: "human", name: "Human Provided" }, { source: "ai", name: "AI Evaluated" }].map(({ source, name }) => {
      const total = MOOD.reduce((sum, m) => sum + count(source, m.key), 0);
      return <div key={name}>
        <h3>{name} <small>{total} {total === 1 ? "reply" : "replies"}</small></h3>
        {total ? <>
          <div className="stack">{MOOD.map((m) => count(source, m.key) > 0 && <span key={m.key} title={`${m.label}: ${count(source, m.key)}`} style={{ flexGrow: count(source, m.key), background: m.color }} />)}</div>
          <p>{MOOD.map((m) => <span key={m.key}><i style={{ background: m.color }} />{m.icon} {m.label} {Math.round((count(source, m.key) / total) * 100)}%</span>)}</p>
        </> : <p className="empty">None yet.</p>}
      </div>;
    })}
  </div>;
}

/** Tokens and cost have different scales, so each gets its own chart instead of two axes in one. */
export function Trend({ rows, name, unit }: { rows: { day: string; value: number }[]; name: string; unit: "tokens" | "inr" }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!rows.length) return <p className="empty">No activity yet.</p>;
  const max = Math.max(...rows.map((r) => r.value)) || 1;
  const show = (v: number) => (unit === "inr" ? `₹${v.toFixed(2)}` : v.toLocaleString("en-IN"));
  const label = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  const shown = hover ?? rows.length - 1;
  return <figure className="trend">
    <figcaption>{name}<strong>{show(rows[shown].value)}</strong><small>{label(rows[shown].day)}</small></figcaption>
    <div onMouseLeave={() => setHover(null)}>{rows.map((r, i) => (
      <button key={r.day} aria-label={`${label(r.day)}: ${show(r.value)}`} className={i === shown ? "on" : ""} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)}>
        <i style={{ height: `${Math.max((r.value / max) * 100, 2)}%` }} /></button>))}</div>
    <p><span>{label(rows[0].day)}</span>{rows.length > 1 && <span>{label(rows.at(-1)!.day)}</span>}</p>
  </figure>;
}

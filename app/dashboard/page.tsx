import Link from "next/link";
import { Bars, Sentiment, Trend } from "@/components/Charts";
import Login from "@/components/Login";
import { dashboardData } from "@/lib/analytics";
import { config } from "@/lib/config";
import { MOOD_LABELS, STAGES, money } from "@/lib/labels";
import { isAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";
const RANGES = [[1, "24 hours"], [7, "7 days"], [30, "30 days"], [365, "1 year"]] as const;

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ days?: string; signin?: string }> }) {
  const admin = await isAdmin();
  const params = await searchParams;
  if (!admin && params.signin) return <Login />;
  const asked = Number(params.days);
  const range = RANGES.some(([d]) => d === asked) ? asked : 7;
  const { totals, spend, types, moods, trend, stages, recent } = await dashboardData(range);
  const inr = (usd: number) => money(usd, config.inrPerUsd);
  const rated = totals.human + totals.ai;
  const happy = moods.filter((m) => m.mood === "happy").reduce((sum, m) => sum + m.n, 0);
  return (
    <main className="dash">
      <header>
        <div><h1>Agent analytics</h1><p>Alumnx AI Labs Assistant</p></div>
        <nav aria-label="Time range">{RANGES.map(([d, name]) => <Link key={d} href={`/dashboard?days=${d}`} aria-current={d === range ? "page" : undefined}>{name}</Link>)}</nav>
      </header>

      {!admin && <p className="demo">Demo view: all numbers are real, and chat text is hidden. <Link href="/dashboard?signin=1">Team sign in</Link></p>}

      <section className="tiles">
        <div><span>Conversations</span><strong>{totals.conversations}</strong></div>
        <div><span>Questions</span><strong>{totals.queries}</strong></div>
        <div><span>Happy replies</span><strong>{rated ? `${Math.round((happy / rated) * 100)}%` : "–"}</strong><small>{totals.human} rated by users, {totals.ai} by AI</small></div>
        <div><span>Tokens</span><strong>{(spend.input + spend.output).toLocaleString("en-IN")}</strong><small>{spend.input.toLocaleString("en-IN")} in, {spend.output.toLocaleString("en-IN")} out</small></div>
        <div><span>Estimated cost</span><strong>{inr(spend.cost)}</strong><small>${spend.cost.toFixed(4)}</small></div>
      </section>

      <div className="grid">
        <section><h2>What people ask about</h2><Bars rows={types as any} /></section>
        <section><h2>Sentiment by source</h2><Sentiment rows={moods as any} /></section>
        <section><h2>Usage by day</h2><div className="trends">
          <Trend name="Tokens" unit="tokens" rows={trend.map((t) => ({ day: t.day, value: t.tokens }))} />
          <Trend name="Cost" unit="inr" rows={trend.map((t) => ({ day: t.day, value: t.cost * config.inrPerUsd }))} />
        </div></section>
        <section><h2>Cost by step</h2><div className="wide"><table>
          <thead><tr><th>Step</th><th>Calls</th><th>Tokens in</th><th>Tokens out</th><th>Cost</th></tr></thead>
          <tbody>{stages.map((s) => <tr key={s.stage}><td>{STAGES[s.stage] ?? s.stage}</td><td>{s.calls}</td><td>{s.input.toLocaleString("en-IN")}</td><td>{s.output.toLocaleString("en-IN")}</td><td>{inr(s.cost)}</td></tr>)}</tbody>
        </table></div></section>
      </div>

      <section><h2>Conversations</h2>
        {recent.length ? <div className="wide"><table>
          <thead><tr><th>{admin ? "First question" : "Conversation"}</th><th>Questions</th><th>Sentiment</th><th>Source</th><th>Tokens in / out</th><th>Cost</th></tr></thead>
          <tbody>{recent.map((c) => <tr key={c.id}>
            <td>{admin ? <Link href={`/dashboard/${c.id}`}>{c.title}</Link> : `Chat ${String(c.id).slice(0, 4)} (text hidden)`}</td><td>{c.queries}</td><td>{MOOD_LABELS[c.mood] ?? "Not rated"}</td>
            <td>{c.mood ? <span className={`tag ${c.source}`}>{c.source === "human" ? "Human Provided" : "AI Evaluated"}</span> : "–"}</td>
            <td>{c.input.toLocaleString("en-IN")} / {c.output.toLocaleString("en-IN")}</td><td>{inr(c.cost)}</td></tr>)}</tbody>
        </table></div> : <p className="empty">No conversations in this period.</p>}
      </section>
    </main>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import Login from "@/components/Login";
import RichText from "@/components/RichText";
import { conversationData } from "@/lib/analytics";
import { config } from "@/lib/config";
import { isUuid } from "@/lib/errors";
import { MOOD_LABELS, STAGES, money } from "@/lib/labels";
import { isAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) return <Login />;
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const { conversation, messages, usage } = await conversationData(id);
  if (!conversation) notFound();
  const total = usage.reduce((sum, u) => sum + u.cost, 0);
  return (
    <main className="dash">
      <header><div><Link href="/dashboard">← All conversations</Link><h1>{conversation.title}</h1>
        <p>{conversation.summary ?? "No summary yet."}</p></div><p>Total cost {money(total, config.inrPerUsd)}</p></header>
      {messages.map((m) => {
        const steps = usage.filter((u) => u.query_id === m.id);
        return <section key={m.id} className={`log ${m.role}`}>
          <h2>{m.role === "user" ? "User" : "Assistant"}</h2>
          <RichText text={m.content} />
          {m.role === "assistant" && <>
            <p className="facts">
              <span>{m.question_type ?? "Not labelled"}</span>
              {m.human_feedback && <span className="tag human">Human Provided: {MOOD_LABELS[m.human_feedback]}</span>}
              {m.ai_sentiment && <span className="tag ai">AI Evaluated: {MOOD_LABELS[m.ai_sentiment]}</span>}
            </p>
            <div className="wide"><table><thead><tr><th>Step</th><th>Tokens in</th><th>Tokens out</th><th>Cost</th></tr></thead>
              <tbody>{steps.map((s, i) => <tr key={i}><td>{STAGES[s.stage] ?? s.stage}</td><td>{s.estimated && "~"}{s.input_tokens.toLocaleString("en-IN")}</td><td>{s.output_tokens.toLocaleString("en-IN")}</td><td>{money(s.cost, config.inrPerUsd)}</td></tr>)}
                <tr className="sum"><td>Total for this reply</td><td>{steps.reduce((n, s) => n + s.input_tokens, 0).toLocaleString("en-IN")}</td><td>{steps.reduce((n, s) => n + s.output_tokens, 0).toLocaleString("en-IN")}</td><td>{money(steps.reduce((n, s) => n + s.cost, 0), config.inrPerUsd)}</td></tr>
              </tbody></table></div>
          </>}
        </section>;
      })}
    </main>
  );
}

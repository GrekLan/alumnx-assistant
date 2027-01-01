"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import RichText from "./RichText";
import Usage from "./Usage";

interface Job { title: string; company: string; location: string; url: string; experience?: string; score: number | null; why: string; missing: string }
interface Message {
  id: string; role: "user" | "assistant"; content: string; created_at: string;
  attachment?: string | null; jobs?: Job[] | null; sources?: string[] | null; human_feedback?: Mood | null; failed?: boolean;
}
interface Conversation { id: string; title: string; updated_at: string; last_message: string | null }
type Mood = "happy" | "neutral" | "not_happy";

const MOODS: { value: Mood; icon: string; label: string }[] = [
  { value: "happy", icon: "😊", label: "Happy" },
  { value: "neutral", icon: "😐", label: "Neutral" },
  { value: "not_happy", icon: "🙁", label: "Not happy" },
];
const STARTERS = ["What programs does Alumnx offer?", "When does the next cohort start, and what does it cost?", "How do I become an FDE?", "Find AI Engineer jobs"];
const RESUME_MESSAGE = "Here is my resume. Which jobs fit me?";

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
const day = (iso: string) => {
  const date = new Date(iso);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86400000);
  return days === 0 ? "Today" : days === 1 ? "Yesterday" : date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
};

export default function Chat() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resume, setResume] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [showList, setShowList] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const busy = status !== null;

  const refresh = useCallback(async () => {
    const response = await fetch("/api/conversations");
    if (!response.ok) return [];
    const data = await response.json();
    setConversations(data.conversations);
    setResume(data.resume);
    return data.conversations as Conversation[];
  }, []);

  const openChat = useCallback(async (id: string) => {
    const response = await fetch(`/api/conversations/${id}`);
    if (!response.ok) return setError("I could not open that chat. Please try again.");
    setMessages((await response.json()).messages);
    setActive(id);
    setShowList(false);
    setError(null);
  }, []);

  // Returning visitors continue where they left off.
  useEffect(() => { refresh().then((list) => { if (list[0]) openChat(list[0].id); }); }, [refresh, openChat]);
  useEffect(() => { bottom.current?.scrollIntoView({ block: "end" }); }, [messages, status]);

  function newChat() {
    setActive(null); setMessages([]); setError(null); setShowList(false);
    input.current?.focus();
  }

  async function send(content: string, attachment?: string) {
    const trimmed = content.trim();
    if (!trimmed || (busy && !attachment)) return;
    const localId = `local-${Date.now()}`;
    setError(null);
    setText("");
    setStatus("typing…");
    setMessages((list) => [...list, { id: localId, role: "user", content: trimmed, attachment, created_at: new Date().toISOString() }]);
    let failure: string | null = "The connection was lost. Please try again.";
    try {
      const response = await fetch("/api/chat", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: trimmed, conversationId: active, attachment }),
      });
      if (!response.ok || !response.body) {
        failure = (await response.json().catch(() => null))?.error ?? failure;
      } else {
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += value;
          const lines = buffer.split("\n");
          buffer = lines.pop()!;
          for (const line of lines) {
            const event = JSON.parse(line);
            if (event.type === "conversation") setActive(event.id);
            if (event.type === "status") setStatus(event.status);
            if (event.type === "error") failure = event.error;
            if (event.type === "message") { failure = null; setMessages((list) => [...list, event.message]); }
          }
        }
      }
    } catch { /* keep the connection message */ }
    if (failure) {
      setError(failure);
      setMessages((list) => list.map((m) => (m.id === localId ? { ...m, failed: true } : m)));
    }
    setStatus(null);
    refresh();
  }

  async function upload(selected: File | undefined) {
    if (file.current) file.current.value = "";
    if (!selected || busy) return;
    if (selected.size > 4 * 1024 * 1024) return setError("That file is over 4 MB. Please upload a smaller one.");
    setError(null);
    setStatus("Reading your resume…");
    const form = new FormData();
    form.append("file", selected);
    try {
      const response = await fetch("/api/resume", { method: "POST", body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setResume(data.name);
      await send(RESUME_MESSAGE, data.name);
    } catch (e) {
      setStatus(null);
      setError(e instanceof Error && !(e instanceof SyntaxError) && !(e instanceof TypeError) ? e.message : "The upload failed. Please try again.");
    }
  }

  async function removeResume() {
    if (!confirm("Delete your saved resume details? Your chats will stay.")) return;
    await fetch("/api/resume", { method: "DELETE" });
    setResume(null);
  }

  async function removeChat(id: string) {
    if (!confirm("Delete this chat? This cannot be undone.")) return;
    await fetch(`/api/conversations/${id}`, { method: "DELETE" });
    if (id === active) newChat();
    refresh();
  }

  async function rate(id: string, value: Mood) {
    const old = messages.find((m) => m.id === id)?.human_feedback ?? null;
    const next = old === value ? null : value;
    const apply = (mood: Mood | null) => setMessages((list) => list.map((m) => (m.id === id ? { ...m, human_feedback: mood } : m)));
    apply(next);
    const response = await fetch("/api/feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messageId: id, value: next }) }).catch(() => null);
    if (!response?.ok) { apply(old); setError("Your feedback was not saved. Please try again."); }
  }

  return (
    <main className={`shell ${showList ? "list-open" : ""}`}>
      <aside className="chats" aria-label="Your chats">
        <header className="bar"><h2>Chats</h2><button className="new" onClick={newChat} disabled={busy}>New chat</button></header>
        <ul>
          {conversations.map((c) => (
            <li key={c.id} className={c.id === active ? "on" : ""}>
              <button className="open" onClick={() => openChat(c.id)} disabled={busy}>
                <span className="title">{c.title}</span><span className="when">{day(c.updated_at)}</span>
                <span className="last">{c.last_message}</span>
              </button>
              <button className="icon" onClick={() => removeChat(c.id)} disabled={busy} aria-label={`Delete chat: ${c.title}`}>🗑</button>
            </li>
          ))}
          {!conversations.length && <li className="none">Your chats will appear here.</li>}
        </ul>
        {resume && <div className="resume"><span>📄 {resume}</span><button onClick={removeResume}>Delete resume data</button></div>}
        <a className="team" href="/dashboard" target="_blank" rel="noopener">Analytics dashboard ↗</a>
      </aside>

      <section className="chat" aria-label="Conversation">
        <header className="bar">
          <button className="back" onClick={() => setShowList(true)} aria-label="Show chats">☰</button>
          <span className="avatar" aria-hidden>A</span>
          <div><h1>Alumnx AI Labs Assistant</h1><p aria-live="polite">{status ?? "online"}</p></div>
          <button className="new small" onClick={newChat} disabled={busy}>New chat</button>
        </header>

        <div className="scroll">
          {!messages.length && (
            <div className="welcome">
              <h2>Hi! 👋 How can I help?</h2>
              <p>Ask about Alumnx programs, fees and careers. Or upload your resume, and I&apos;ll find jobs that fit.</p>
              <div>{STARTERS.map((s) => <button key={s} onClick={() => send(s)} disabled={busy}>{s}</button>)}
                <button onClick={() => file.current?.click()} disabled={busy}>📎 Match jobs to my resume</button></div>
              <small>You are chatting with an AI. The resume file is not stored, and contact details are removed before the AI reads it.</small>
            </div>
          )}
          {messages.map((m, i) => (
            <div key={m.id} className="turn">
              {(i === 0 || day(messages[i - 1].created_at) !== day(m.created_at)) && <span className="date">{day(m.created_at)}</span>}
              <article className={`bubble ${m.role}`}>
                {m.attachment && <div className="attachment">📄 <span>{m.attachment}</span></div>}
                <RichText text={m.content} />
                {!!m.jobs?.length && <ul className="jobs">{m.jobs.map((job) => (
                  <li key={job.url + job.title}>
                    <div className="job-top"><strong>{job.title}</strong>{job.score !== null && <span>{job.score}% fit</span>}</div>
                    <p className="job-place">{[job.company, job.location, job.experience].filter(Boolean).join(" · ")}</p>
                    {job.why && <p>{job.score !== null && <b>Why: </b>}{job.why}</p>}
                    {job.missing && <p><b>Gap:</b> {job.missing}</p>}
                    <a href={job.url} target="_blank" rel="noopener noreferrer">View job ↗</a>
                  </li>))}</ul>}
                {!!m.sources?.length && <details className="sources"><summary>From the Knowledge Base</summary><ul>{m.sources.map((s) => <li key={s}>{s}</li>)}</ul></details>}
                <footer>{time(m.created_at)}{m.role === "user" && <span className={m.failed ? "bad" : "ticks"}>{m.failed ? " not answered" : " ✓✓"}</span>}</footer>
              </article>
              {m.role === "assistant" && (
                <div className="under">
                  <div role="group" aria-label="Was this helpful?">{MOODS.map((mood) => (
                    <button key={mood.value} title={mood.label} aria-label={mood.label} aria-pressed={m.human_feedback === mood.value} onClick={() => rate(m.id, mood.value)}>{mood.icon}</button>))}</div>
                  <Usage messageId={m.id} />
                </div>)}
            </div>
          ))}
          {busy && <div className="bubble assistant typing"><i /><i /><i /><span>{status}</span></div>}
          <div ref={bottom} />
        </div>

        {error && <div className="error" role="alert">{error}<button onClick={() => setError(null)} aria-label="Dismiss">✕</button></div>}
        <form className="composer" onSubmit={(e) => { e.preventDefault(); send(text); }}>
          <input ref={file} type="file" hidden accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(e) => upload(e.target.files?.[0])} />
          <button type="button" onClick={() => file.current?.click()} disabled={busy} aria-label="Upload resume" title="Upload resume (PDF or Word)">📎</button>
          <textarea ref={input} rows={1} value={text} maxLength={2000} placeholder="Type a message" aria-label="Message"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(text); } }} />
          <button className="send" disabled={busy || !text.trim()} aria-label="Send">➤</button>
        </form>
      </section>
    </main>
  );
}

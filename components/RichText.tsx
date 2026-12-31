import { Fragment, type ReactNode } from "react";

/** Shows *bold*, "- " lists and links. It builds React nodes, never raw HTML, so a reply cannot inject code. */
export default function RichText({ text }: { text: string }) {
  const out: ReactNode[] = [];
  let items: string[] = [];
  const flush = () => {
    if (items.length) out.push(<ul key={out.length}>{items.map((item, i) => <li key={i}>{inline(item)}</li>)}</ul>);
    items = [];
  };
  for (const line of text.split("\n")) {
    const bullet = line.match(/^\s*(?:[-•]|\*(?=\s))\s+(.*)/);
    if (bullet) { items.push(bullet[1]); continue; }
    flush();
    if (line.trim()) out.push(<p key={out.length}>{inline(line)}</p>);
  }
  flush();
  return <>{out}</>;
}

const TOKEN = /(\*\*?[^*\n]+\*\*?|https?:\/\/[^\s)]+|[\w.+-]+@[\w-]+\.[\w.]*\w|\b(?:alumnx\.com|linkedin\.com|chat\.whatsapp\.com)(?:\/[\w/-]*)?)/g;

function inline(text: string): ReactNode[] {
  return text.split(TOKEN).map((part, i) => {
    if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;
    if (part.startsWith("*")) return <strong key={i}>{part.replace(/^\*+|\*+$/g, "")}</strong>;
    if (part.includes("@")) return <a key={i} href={`mailto:${part}`}>{part}</a>;
    const url = part.replace(/[.,;:!?]+$/, "");
    return <Fragment key={i}><a href={/^https?:/.test(url) ? url : `https://${url}`} target="_blank" rel="noopener noreferrer">{url}</a>{part.slice(url.length)}</Fragment>;
  });
}

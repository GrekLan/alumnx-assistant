"use client";

import { useState } from "react";
import { STAGES, money } from "@/lib/labels";

interface Data {
  steps: { stage: string; model: string; input_tokens: number; output_tokens: number; estimated: boolean; cost_usd: number }[];
  chat: { input: number; output: number; cost: number }; inrPerUsd: number;
}

/** "Tokens and cost" under each reply: every step, this reply's total, and the whole chat. */
export default function Usage({ messageId }: { messageId: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [open, setOpen] = useState(false);
  async function toggle() {
    if (open) return setOpen(false);
    const response = await fetch(`/api/usage/${messageId}`);
    if (response.ok) { setData(await response.json()); setOpen(true); }
  }
  const sum = (key: "input_tokens" | "output_tokens" | "cost_usd") => data?.steps.reduce((total, s) => total + s[key], 0) ?? 0;
  return (
    <div className="usage">
      <button onClick={toggle} aria-expanded={open}>Tokens and cost</button>
      {open && data && <table>
        <thead><tr><th>Step</th><th>In</th><th>Out</th><th>Cost</th></tr></thead>
        <tbody>{data.steps.map((s, i) => <tr key={i}><td title={s.model}>{STAGES[s.stage] ?? s.stage}</td><td>{s.estimated && "~"}{s.input_tokens.toLocaleString()}</td><td>{s.output_tokens.toLocaleString()}</td><td>{money(s.cost_usd, data.inrPerUsd)}</td></tr>)}</tbody>
        <tfoot>
          <tr><td>This reply</td><td>{sum("input_tokens").toLocaleString()}</td><td>{sum("output_tokens").toLocaleString()}</td><td>{money(sum("cost_usd"), data.inrPerUsd)}</td></tr>
          <tr><td>This chat</td><td>{data.chat.input.toLocaleString()}</td><td>{data.chat.output.toLocaleString()}</td><td>{money(data.chat.cost, data.inrPerUsd)}</td></tr>
        </tfoot>
      </table>}
    </div>
  );
}

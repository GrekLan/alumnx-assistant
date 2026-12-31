/** Asks every question in eval/questions.json and checks the facts in the answers. Paced for 30 requests a minute. */
import { readFileSync, writeFileSync } from "node:fs";
import type { Content } from "@google/genai";
import { runAgent } from "../lib/agent";
import { config } from "../lib/config";
import { query } from "../lib/db";
import { NOT_FOUND } from "../lib/prompt";

interface Case { q?: string; chat?: string[]; need?: string[]; avoid?: string[]; missing?: boolean; why?: string }
const cases: Case[] = JSON.parse(readFileSync(new URL("../eval/questions.json", import.meta.url), "utf8"));
const has = (text: string, options: string) => options.split("|").some((o) => new RegExp(`(?<![\\p{L}\\p{N}])${o.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "iu").test(text));

if (!(await query(`SELECT 1 FROM kb_chunks LIMIT 1`)).length) throw new Error("The Knowledge Base is empty. Run: npm run ingest");
const [{ start }] = await query(`SELECT coalesce(max(id), 0) AS start FROM llm_calls`);
const lines: string[] = [];
let passed = 0;
for (const [i, test] of cases.entries()) {
  const turns = test.chat ?? [test.q!];
  const history: Content[] = [];
  let text = "";
  let retrieved: string[] | undefined;
  const problems: string[] = [];
  try {
    for (const turn of turns) {
      ({ text, retrieved } = await runAgent(turn, { history: [...history], profile: null, summary: null, pastChats: [] }, {}, () => {}));
      history.push({ role: "user", parts: [{ text: turn }] }, { role: "model", parts: [{ text }] });
    }
    // "₹20060" and "₹20,060" are both correct.
    const answer = `${text} ${text.replace(/(\d)(?=(\d{3})+(?!\d))/g, "$1,")}`;
    for (const need of test.need ?? []) if (!has(answer, need)) problems.push(`missing "${need}"`);
    for (const avoid of test.avoid ?? []) if (has(answer, avoid)) problems.push(`contains "${avoid}"`);
    if (test.missing && !/don.?t have|not (in|available|mention|specif|listed)|no information|support@alumnx\.com/i.test(text)) problems.push("should say it is not in the Knowledge Base");
    if (!test.missing && test.need && text.includes(NOT_FOUND.slice(0, 40))) problems.push("said the answer is not there");
  } catch (error) { problems.push(`error: ${(error as Error).message}`); }
  if (!problems.length) passed++;
  const line = `${problems.length ? "FAIL" : "pass"}  ${turns.at(-1)}${problems.length ? `\n      ${problems.join("; ")}\n      answer: ${text.slice(0, 300).replace(/\n/g, " ")}\n      retrieved: ${retrieved?.join(" / ") || "no search was made"}` : ""}`;
  console.log(line);
  lines.push(line);
  if (i < cases.length - 1) await new Promise((r) => setTimeout(r, Number(process.env.EVAL_WAIT_MS ?? 6500)));
}
const [cost] = await query(`SELECT coalesce(sum(cost_usd), 0)::float8 AS usd, coalesce(sum(input_tokens), 0)::int AS input, coalesce(sum(output_tokens), 0)::int AS output FROM llm_calls WHERE id > $1`, [start]);
const summary = `\n${passed} of ${cases.length} passed. Average per question: ${Math.round(cost.input / cases.length)} tokens in, ${Math.round(cost.output / cases.length)} out, Rs ${((cost.usd * config.inrPerUsd) / cases.length).toFixed(3)}. Total: Rs ${(cost.usd * config.inrPerUsd).toFixed(2)}.`;
console.log(summary);
writeFileSync(new URL("../eval/results.txt", import.meta.url), `${new Date().toISOString()}\n${lines.join("\n")}\n${summary}\n`);
process.exit(0);

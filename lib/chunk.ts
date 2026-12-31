import { parse, type HTMLElement } from "node-html-parser";
import { estimateTokens } from "./gemini";

export interface Chunk { section: string; content: string; tokens: number }

const MAX_TOKENS = 500;
const MIN_TOKENS = 60;
const TOPIC_TOKENS = 350;

/**
 * Splits the Knowledge Base by its own headings, so one chunk holds one complete topic.
 *  - A table stays with its column headers: "Fee: Rs 20,060" never loses its plan.
 *  - The curriculum gets one chunk per week, plus an overview of all weeks.
 *  - Short sub-sections of one topic stay together, up to 350 tokens.
 *  - Sections above 500 tokens split between lines. Very small ones join the section before.
 */
export function chunkKnowledgeBase(html: string): Chunk[] {
  const sections: { path: string[]; lines: string[]; alone?: boolean }[] = [];
  let path: string[] = [];
  let current: { path: string[]; lines: string[]; alone?: boolean } | undefined;
  const open = (newPath: string[]) => {
    path = newPath;
    current = { path, lines: [] };
    sections.push(current);
  };

  for (const block of blocks(parse(html))) {
    const level = /^H([1-3])$/.exec(block.tagName)?.[1];
    if (level) {
      // One heading in the document also holds a sentence, split by a line break.
      const parts = lines(block);
      const title = parts.pop();
      if (!title) continue;
      if (Number(level) === 1) open([title]);
      else if (path.length) open([...path.slice(0, Number(level) - 1), title]);
      if (parts.length) current?.lines.push(...parts);
      continue;
    }
    if (!current) continue; // cover page and table of contents
    if (block.tagName !== "TABLE") {
      current.lines.push(...lines(block));
      continue;
    }
    const rows = block.querySelectorAll("tr").map((row) => row.querySelectorAll("td,th").map(lines));
    if (/curriculum/i.test(current.path.at(-1)!) && rows[0]?.[0]?.[0] === "Week") {
      const parent = current.path;
      current.alone = true;
      const [, ...weeks] = rows;
      current.lines.push("All weeks at a glance:", ...weeks.map(([week, theme, , project]) =>
        `${week.join(" ")}: ${theme.join(", ")}. Weekly project: ${project[0]}`));
      for (const [week, theme, topics, project] of weeks) {
        sections.push({ alone: true, path: [...parent, `${week.join(" ")}: ${theme[0]}`], lines: [
          `Dates: ${theme.slice(1).join(" ")}`, "Daily topics (Mon to Fri):", ...topics, `Weekly project: ${project.join(". ")}`] });
      }
    } else {
      current.lines.push(...tableLines(rows));
    }
  }

  const chunks: Chunk[] = [];
  let last: { path: string[]; alone?: boolean } | undefined;
  for (const { path, lines, alone } of sections) {
    if (!lines.length) continue;
    const text = lines.join("\n");
    const previous = chunks.at(-1);
    if (previous && estimateTokens(text) < MIN_TOKENS && previous.section.split(" > ")[0] === path[0]
      && previous.tokens + estimateTokens(text) <= MAX_TOKENS) {
      previous.content += `\n${path.at(-1)}:\n${text}`;
      previous.tokens = estimateTokens(previous.content);
      continue;
    }
    const topic = path.slice(0, 2);
    if (previous && last && !alone && !last.alone && path.length > 2 && last.path.slice(0, 2).join() === topic.join()
      && previous.tokens + estimateTokens(text) <= TOPIC_TOKENS) {
      if (last.path.length > 2 && previous.section === last.path.join(" > ")) previous.content = `${last.path.at(-1)}:\n${previous.content}`;
      previous.section = topic.join(" > ");
      previous.content += `\n${path.at(-1)}:\n${text}`;
      previous.tokens = estimateTokens(previous.content);
      last = { path: topic };
      continue;
    }
    last = { path, alone };
    for (const part of splitLong(lines)) {
      chunks.push({ section: path.join(" > "), content: part, tokens: estimateTokens(part) });
    }
  }
  return chunks;
}

/** Headings, paragraphs, list items and tables in reading order. Text inside a table is not repeated. */
function blocks(root: HTMLElement): HTMLElement[] {
  const found: HTMLElement[] = [];
  const walk = (node: HTMLElement) => {
    for (const child of node.childNodes as unknown as HTMLElement[]) {
      if (/^(H[1-6]|P|LI|TABLE)$/.test(child.tagName ?? "")) found.push(child);
      else if (child.childNodes?.length && !/^(STYLE|SCRIPT|HEAD)$/.test(child.tagName ?? "")) walk(child);
    }
  };
  walk(root);
  return found;
}

/** The text lines of an element: one per paragraph, list item or <br>. */
function lines(node: HTMLElement): string[] {
  const inner = node.querySelectorAll("p,li");
  return (inner.length ? inner : [node]).flatMap((element) =>
    element.innerHTML.replace(/<br\s*\/?>/gi, "\n").split("\n").map((part) =>
      parse(part).text.replace(/[\s\u00a0]+/g, " ").trim()))
    .filter(Boolean);
}

function tableLines(rows: string[][][]): string[] {
  const text = rows.map((row) => row.map((cell) => cell.join(" ")));
  if (rows.length < 2) return text.map((cells) => cells.filter(Boolean).join(". ")).filter(Boolean);
  const [head, ...body] = text;
  if (head.length === 2) return body.map(([key, value]) => value ? `${key}: ${value}` : key);
  return body.map((cells) => cells.map((cell, i) => (i === 0 ? cell : `${head[i]}: ${cell}`)).join(" | "));
}

function splitLong(all: string[]): string[] {
  const parts: string[][] = [[]];
  for (const line of all) {
    const last = parts.at(-1)!;
    if (last.length && estimateTokens([...last, line].join("\n")) > MAX_TOKENS) parts.push([line]);
    else last.push(line);
  }
  return parts.map((part) => part.join("\n"));
}

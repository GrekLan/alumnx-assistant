import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chunkKnowledgeBase } from "../lib/chunk";
import { KB_HTML } from "./fixtures/kb";
import { fakeJobPages, seen, startGemini, startPortal } from "./fixtures/servers";

let stop: (() => void)[] = [];
let lib: any;
const USER = "11111111-1111-4111-8111-111111111111";
const CHAT = "22222222-2222-4222-8222-222222222222";

before(async () => {
  const [gemini, portal] = await Promise.all([startGemini(), startPortal()]);
  stop = [gemini.close, portal.close, fakeJobPages()];
  Object.assign(process.env, { GEMINI_FDE_TALENT_HUNT_KEY: "test", GEMINI_BASE_URL: gemini.url, ALUMNX_MCP_URL: portal.url, PGLITE_DIR: "memory://", SESSION_SECRET: "s", ADMIN_PASSWORD: "p" });
  delete process.env.DATABASE_URL;
  lib = { ...(await import("../lib/db")), ...(await import("../lib/search")), ...(await import("../lib/agent")), ...(await import("../lib/jobs")), ...(await import("../lib/resume")), ...(await import("../lib/gemini")), ...(await import("../lib/pricing")), ...(await import("../lib/analytics")) };
  const chunks = chunkKnowledgeBase(KB_HTML);
  const vectors = await lib.embed(chunks.map((c) => `${c.section}\n${c.content}`), "document");
  for (const [i, c] of chunks.entries()) await lib.query(`INSERT INTO kb_chunks (section, content, tokens, embedding) VALUES ($1,$2,$3,$4::vector)`, [c.section, c.content, c.tokens, JSON.stringify(vectors[i])]);
  await lib.query(`INSERT INTO users (id) VALUES ($1)`, [USER]);
  await lib.query(`INSERT INTO conversations (id, user_id, title) VALUES ($1, $2, 'Test')`, [CHAT, USER]);
});
after(() => { stop.forEach((s) => s()); setTimeout(() => process.exit(), 200).unref(); });

const context = (profile: any = null) => ({ history: [], profile, summary: null, pastChats: [] });
const PROFILE = { headline: "Fresher", skills: ["Python", "LangChain"], years_experience: 0.5, experience: [], qualifications: [], target_roles: ["AI Engineer"], locations: [] };

test("chunks follow headings and keep facts together", () => {
  const chunks = chunkKnowledgeBase(KB_HTML);
  const find = (s: string) => chunks.find((c) => c.section.includes(s))!;
  assert.match(find("3. Our programs").content, /Placement Support \| Who it is for: .* \| Fee \(per participant\): ₹25,000 incl\. GST/);
  assert.equal(chunks.filter((c) => /Week \d: /.test(c.section)).length, 6);
  assert.match(find("Week 4").content, /Feb 8 – Feb 12, 2027[\s\S]*The RAG Chatbot/);
  assert.match(chunks.find((c) => c.section.endsWith("Curriculum, week by week"))!.content, /Week 1: Generative AI & LLM Foundations[\s\S]*Week 6/);
  assert.match(find("6. FDE Talent Hunt").content, /29 Dec 2026 hunt starts/);
  assert.ok(chunks.some((c) => c.content.includes("graduates of 2026 or earlier")), "text inside a heading is kept");
  assert.ok(chunks.every((c) => c.tokens <= 500 && !c.content.includes("color:red") && !c.content.includes("Inside this document")));
  assert.equal(chunks.filter((c) => c.content.includes("₹1,25,000")).length, 1, "table text is not repeated");
});

test("hybrid search finds the right section", async () => {
  for (const [question, expected] of [["What is the fee for the Accelerator with Placement Support?", "₹25,000"], ["When are interns announced?", "7 January"], ["What is taught in week 4 about RAG?", "Feb 8"], ["Where is the office in Kondapur?", "5th Floor"]]) {
    const hits = await lib.searchKnowledgeBase(question);
    assert.equal(hits.length, 4);
    assert.ok(hits.some((h: any) => h.content.includes(expected)), question);
  }
  assert.ok((await lib.searchKnowledgeBase("'); DROP TABLE kb_chunks; -- & | !")).length); // odd input is harmless
});

test("a question uses the Knowledge Base and names its sections", async () => {
  const reply = await lib.runAgent("What does the Accelerator cost?", context(), { conversationId: CHAT }, () => {});
  assert.match(reply.text, /Found/);
  assert.ok(reply.sources.length > 0);
});

test("jobs: duplicates, big experience gaps, weak fits and invented ids are removed; post_job never runs", async () => {
  const reply = await lib.runAgent("Which jobs fit my resume?", context(PROFILE), { conversationId: CHAT }, () => {});
  assert.deepEqual(reply.jobs.map((j: any) => j.url).sort(), ["https://alumnx.com/jobs/aaaa0001", "https://alumnx.com/jobs/aaaa0002", "https://alumnx.com/jobs/c1763546", "https://alumnx.com/jobs/c82517c3"], "no manager role, no job whose page asks for 5+ years");
  assert.deepEqual(reply.jobs.map((j: any) => j.company).sort(), ["Other Co", "PRISM", "Shop", "dubdub"], "same title at two companies is two jobs");
  const by = (company: string) => reply.jobs.find((j: any) => j.company === company);
  assert.equal(by("Shop").location, "Bengaluru, India / Chennai, India / Mumbai, India, remote");
  assert.equal(by("PRISM").location, "Gurugram, India");
  assert.equal(by("PRISM").missing, "Google ADK, LLMS not on your resume");
  assert.deepEqual(lib.missingSkills({ skills: ["LLMS", "Next JS", "Google ADK"] }, { ...PROFILE, skills: ["LLM evaluation", "Next.js"] }), ["Google ADK"]);
  assert.equal(seen.postJob, 0);
  await assert.rejects(lib.callPortal([{ tool: "post_job", text: "x" }]), /not allowed/);
  assert.equal(seen.postJob, 0);
  assert.match((await lib.runAgent("jobs for my resume", context(), {}, () => {})).text, /upload your resume/);
});

test("job search without a resume respects 'freshers' and falls back from an exact phrase to its words", async () => {
  const fresher = await lib.runAgent("AI jobs for freshers", context(), {}, () => {});
  assert.ok(fresher.jobs.length > 0 && fresher.jobs.every((j: any) => !/architect|manager|platform/i.test(j.title)));
  assert.match(fresher.text, /freshers/);
  assert.equal(fresher.jobs[0].experience, "Freshers");
  const related = await lib.runAgent("python jobs", context(), {}, () => {});
  assert.match(related.text, /no job titled exactly/);
  assert.equal(related.jobs[0].title, "Python Developer");
});

test("two questions in one message each get their own passages", async () => {
  const hits = await lib.searchKnowledgeBase(["Where is the office in Kondapur?", "When are interns announced?"]);
  assert.ok(hits.some((h: any) => h.content.includes("5th Floor")) && hits.some((h: any) => h.content.includes("7 January")));
  assert.equal(new Set(hits.map((h: any) => h.id)).size, hits.length);
});

test("the portal's secret link never appears in errors", async () => {
  const url = process.env.ALUMNX_MCP_URL!;
  process.env.ALUMNX_MCP_URL = "http://127.0.0.1:9/mcp/secret-token";
  await assert.rejects(lib.callPortal([{ tool: "search_jobs_by_keyword", text: "x" }]), (e: Error) => !e.message.includes("secret-token"));
  assert.match((await lib.runAgent("AI jobs", context(), {}, () => {})).text, /not responding/);
  process.env.ALUMNX_MCP_URL = url;
});

test("contact details are removed before the model sees a resume", () => {
  const clean = lib.removeContactDetails("Asha Verma\nasha.v@mail.com | +91 98765 43210 | https://github.com/asha | linkedin.com/in/asha\nAddress: 12 Lake Road, Kanpur\nIntern, 2022 - 2026, CGPA 8.23, 500000 users\nAsha Verma built a RAG app in Python.");
  for (const secret of ["Asha", "mail.com", "98765", "github.com/asha", "in/asha", "Lake Road"]) assert.ok(!clean.includes(secret), secret);
  for (const kept of ["2022 - 2026", "8.23", "500000 users", "RAG app in Python"]) assert.ok(clean.includes(kept), kept);
});

test("reads PDF and Word resumes, refuses other files", async () => {
  const text = "Python developer with LangChain and FastAPI projects. B.Tech in Information Technology. Built and deployed a RAG chatbot for students.";
  const { PDFDocument } = await import("pdf-lib");
  const pdf = await PDFDocument.create(); pdf.addPage([900, 400]).drawText(text, { x: 20, y: 300, size: 10 });
  assert.match(await lib.extractResumeText("cv.pdf", await pdf.save()), /LangChain/);
  const { Document, Packer, Paragraph } = await import("docx");
  const docx = await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph(text)] }] }));
  assert.match(await lib.extractResumeText("cv.docx", new Uint8Array(docx)), /LangChain/);
  await assert.rejects(lib.extractResumeText("cv.pdf", new TextEncoder().encode("<html>not a pdf</html>")), /PDF or Word/);
  await assert.rejects(lib.extractResumeText("cv.pdf", new Uint8Array([0x25, 0x50, 0x44, 0x46, 1, 2])), /could not open/);
});

test("job pages outside alumnx.com are never fetched", async () => {
  const job = { title: "X", company: "", location: "", mode: "", url: "https://evil.example/jobs/1", minYears: null, maxYears: null, skills: [], description: "" };
  assert.deepEqual(await lib.addDetails([job]), [job]);
});

test("short sub-sections of one topic stay in one chunk", () => {
  const text = "word ".repeat(70);
  const chunks = chunkKnowledgeBase(`<h1>3. Programs</h1><h2>3.2 Mentorship</h2><p>Limited to 5 leaders. ${text}</p><h3>Included</h3><p>Sessions. ${text}</p><h3>Who for</h3><p>CXOs. ${text}</p><h2>3.3 Other</h2><p>${text}</p>`);
  assert.deepEqual(chunks.map((c) => c.section), ["3. Programs > 3.2 Mentorship", "3. Programs > 3.3 Other"]);
  assert.match(chunks[0].content, /5 leaders[\s\S]*Included:\nSessions[\s\S]*Who for:\nCXOs/);
});

test("experience text is understood", () => {
  assert.deepEqual(lib.parseYears("3-5 years"), { minYears: 3, maxYears: 5 });
  assert.deepEqual(lib.parseYears("8+ years"), { minYears: 8, maxYears: null });
  assert.deepEqual(lib.parseYears("Fresher"), { minYears: 0, maxYears: 1 });
  assert.deepEqual(lib.parseYears(""), { minYears: null, maxYears: null });
});

test("Gemini outages retry, then use the backup model; an empty budget stops at once", async () => {
  seen.failNext = [502, 502];
  await lib.generate({ stage: "agent", system: "s", contents: [{ role: "user", parts: [{ text: "hi" }] }] });
  const [last] = await lib.query(`SELECT model FROM llm_calls ORDER BY id DESC LIMIT 1`);
  assert.equal(last.model, "gemini-3.5-flash-lite");
  seen.failNext = [429];
  await assert.rejects(lib.generate({ stage: "agent", system: "s", contents: [{ role: "user", parts: [{ text: "hi" }] }] }), /budget/);
});

test("cost, sentiment sources and dashboard totals are correct", async () => {
  assert.equal(lib.costUsd("gemini-3.1-flash-lite", 1_000_000, 1_000_000), 1.75);
  const [a] = await lib.query(`INSERT INTO messages (conversation_id, role, content) VALUES ($1, 'user', 'Thanks!'), ($1, 'assistant', 'Welcome') RETURNING id`, [CHAT]).then((r: any[]) => r.slice(1));
  await lib.classifyTurn(CHAT, a.id);
  let data = await lib.dashboardData(7);
  assert.deepEqual(data.moods, [{ mood: "happy", source: "ai", n: 1 }]);
  await lib.query(`UPDATE messages SET human_feedback = 'not_happy' WHERE id = $1`, [a.id]);
  data = await lib.dashboardData(7);
  assert.deepEqual(data.moods, [{ mood: "not_happy", source: "human", n: 1 }], "the human rating wins");
  const [kept] = await lib.query(`SELECT ai_sentiment FROM messages WHERE id = $1`, [a.id]);
  assert.equal(kept.ai_sentiment, "happy", "the AI rating is still stored");
  assert.equal(data.recent[0].source, "human");
  const stageCost = data.stages.reduce((n: number, s: any) => n + s.cost, 0);
  assert.ok(Math.abs(stageCost - data.spend.cost) < 1e-9);
});

# Alumnx AI Labs Assistant

A WhatsApp-style web assistant for Alumnx AI Labs. It answers questions from the official Knowledge Base, matches a resume to openings on the Alumnx Jobs portal, and shows the team what people ask, how they feel and what it costs.

**Live app:** https://alumnx-assistant-rho.vercel.app
**Analytics dashboard:** https://alumnx-assistant-rho.vercel.app/dashboard (public demo view, with chat text hidden)

![Architecture](docs/architecture.png)

## What it does

- **Answers from the Knowledge Base only.** Each answer lists the sections used. If the answer is not there, the assistant says so and gives the support contact.
- **Matches jobs to a resume.** Upload a PDF or Word file in the chat. Jobs are merged, filtered and ranked, each with a reason, a gap and the portal's own link.
- **Remembers.** Chats, summaries and the resume profile are kept, so visitors can return and continue.
- **Shows tokens and cost** for every step, reply and chat.
- **Has an analytics dashboard** at `/dashboard`. Human Provided and AI Evaluated sentiment are stored and shown separately.

## Run it

You need Node.js 22 or newer.

```bash
npm install
cp .env.example .env     # then fill it in; on Windows: copy .env.example .env
npm run check            # tests the Gemini key and the jobs portal
npm run ingest           # loads the Knowledge Base
npm run dev              # opens http://localhost:3000
```

Leave `DATABASE_URL` empty on a laptop. The app then uses a Postgres database stored in `.data/`, with no account needed. That database allows one program at a time, so stop `npm run dev` before running `ingest` or `eval`.

| Command | What it does |
|---|---|
| `npm test` | Tests the app against stand-in services. Free, no key needed |
| `npm run eval` | Asks the real model 45 questions and checks the facts |
| `npm run ingest` | Reloads the Knowledge Base after the document changes |

## Deploy to Vercel

1. Create a free Neon Postgres database and copy its connection string.
2. Put it in `DATABASE_URL` in your local `.env`, then run `npm run ingest` once.
3. Import the GitHub repository in Vercel and add every variable from `.env.example`.
4. Deploy.

## How it works

```
Chat -> API (session, limits, history) -> Agent (gemini-3.1-flash-lite) picks one:
  A. search_knowledge_base -> embed question -> search by meaning + exact words -> top 4 chunks -> answer
  B. find_jobs_for_resume / search_jobs -> Alumnx Jobs MCP -> merge -> filter -> rank -> job cards
  C. no tool -> answer from the chat history
After the reply -> question type + sentiment + summary (one call) -> dashboard
```

| File | Purpose |
|---|---|
| `lib/agent.ts` | The agent loop, its tools, and the after-reply labels |
| `lib/prompt.ts` | The system prompt |
| `lib/chunk.ts`, `lib/search.ts` | Splitting and searching the Knowledge Base |
| `lib/jobs.ts` | MCP connection, filters and ranking |
| `lib/resume.ts` | Reading resumes and removing contact details |
| `lib/gemini.ts` | Every model call, with retries and cost logging |

## Decisions and reasons

- **One small model for everything.** The steps are short and well defined, and Flash-Lite costs least. If Google is down, the last retry uses `gemini-3.5-flash-lite`.
- **Chunks follow the document's headings.** One heading is one topic, so a fee stays with its plan. Short sub-sections of one topic stay together. The curriculum has one chunk per week plus an overview of all six.
- **Two searches, merged.** Meaning handles different wording. Exact words catch names, fees and dates.
- **Code before model for jobs.** Duplicates, senior titles and large experience gaps are removed by plain rules, and skill gaps are worked out in code. The model only ranks what is left, and weak matches are not shown.
- **Job details come from the job's own page.** The portal's search returns only a title, place and experience. The app reads the company and description from each promising job's public page before ranking, and caches them for an hour.
- **Broad job search, strict filter.** The portal matches exact phrases, so the app also searches single words and skills, then filters and ranks the results.
- **The model never writes job links.** Titles, companies and links are copied from the portal's data, so they cannot be invented.
- **Replies arrive whole.** Like a real chat, the visitor sees progress and then the message.
- **No agent framework.** The loop is short, and the organisers tested their key only with Google's SDK.

## Quality

`npm run eval` passed 45 of 45 questions on 31 Dec 2026. The set covers fees, dates, follow-ups, two questions in one message, Hinglish, prompt injection, and facts the Knowledge Base does not contain. It checks for key facts, not writing style. The first 40 questions all passed too, yet using the live app still exposed gaps, so those cases were fixed and added.

## Security and privacy

- Keys and the personal MCP link exist only in environment variables, and are removed from error messages.
- Only the two search tools can be called. `post_job` is blocked in code and covered by a test.
- Resume files are read in memory and never stored. Emails, phone numbers, links and the name are removed before the model sees the text, because the key provider logs requests. This is pattern matching, so it is best effort.
- Visitors can delete a chat or their resume data. Signed cookies keep each visitor's chats private.
- The dashboard shows only numbers to the public. Chat text needs the team password.
- Knowledge Base, resume and job texts are treated as data, not instructions.

## Limits

- The key allows 30 requests a minute, and a Knowledge Base question uses about 4.
- Scanned resumes and old `.doc` files are not supported.
- Chats belong to one browser. A new device starts fresh, because there is no login.
- Embedding token counts are estimates (marked `~`), as that API does not report them.

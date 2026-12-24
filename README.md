<!-- client-readme -->
# Docent

**An AI docs assistant that answers customer questions from your own files, with a citation on every answer.**

[![CI](https://github.com/hemel18681/docent/actions/workflows/ci.yml/badge.svg)](https://github.com/hemel18681/docent/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
![Node 22](https://img.shields.io/badge/Node-22-339933?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![NestJS](https://img.shields.io/badge/NestJS-11-E0234E?logo=nestjs&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![Postgres](https://img.shields.io/badge/Postgres-pgvector-4169E1?logo=postgresql&logoColor=white)
![RAG](https://img.shields.io/badge/RAG-Ollama%20%7C%20Groq%20%7C%20Gemini-6E56CF)

[Features](#features) · [Screenshots](#screenshots) · [Architecture](#architecture) · [Quick start](#quick-start) · [Tests](#tests) · [Status and roadmap](#status-and-roadmap)

Docent is a docs assistant for small businesses. You upload help articles, policies or manuals, and it answers customer questions using only those files. Every answer shows the passage and page it came from, and when the documents don't cover a question it says so instead of guessing.

This repository covers milestones M0 to M4 of the project plan, plus the sign-in and rate limit from M5: upload and indexing, hybrid search, streamed answers with citations, the console (chat test, documents, branding and embed, conversations), and the website widget with an allow-list. The rest of M5 (the 30-question eval and the prompt-injection test file) and the free deploy (M6) come next.

Everything here runs at zero cost: local models through Ollama, or a hosted free tier.

## Highlights

- Retrieval-augmented generation (RAG) with hybrid search: vector similarity plus Postgres full-text, merged with reciprocal rank fusion.
- Streamed answers (server-sent events) that cite the exact passage and page, and say so when the documents don't cover a question.
- Works with any OpenAI-compatible model: Ollama on your machine, or the Groq or Gemini free tier hosted. Runs at zero cost.
- A console for documents, branding, conversations and settings, plus an embeddable website widget with a domain allow-list.
- Typed end to end in TypeScript, with offline fake models so every test runs without a network.

## Tech stack

| Layer | Technology |
| --- | --- |
| API | NestJS 11, TypeScript, server-sent events |
| Web | Next.js 16, React 19 |
| Data | Postgres with pgvector and full-text search (or in memory for a quick try) |
| AI | OpenAI-compatible chat and embedding APIs: Ollama, Groq, Gemini |
| Ops | Docker Compose, GitHub Actions CI |

## Screenshots

**Live demo:** [docent-ai-demo.vercel.app](https://docent-ai-demo.vercel.app). Try the chat widget on the [sample shop page](https://docent-ai-demo.vercel.app/sample), or sign in to the console with the read-only demo account shown on the sign-in page. It runs on free tiers (Vercel, Render, Neon, Groq, Gemini), so the first request after a quiet spell can take up to a minute while the API wakes up.

Screenshots are coming soon. To run it yourself, follow the [quick start](#quick-start): it runs locally in a few minutes with no accounts.

<!-- Add images to docs/screenshots/ and list them here, for example:
![Dashboard](docs/screenshots/dashboard.png) -->

## Demo logins

| Who | Where or sign-in | Notes |
| --- | --- | --- |
| Console | http://localhost:3000 | No sign-in with the quick start. With `ADMIN_TOKEN` set (Docker uses `change-me`), sign in as `owner@docent.local` (or your `OWNER_EMAIL`) with that value as the password, then invite your team from the Team page. |
| Sample website | http://localhost:3000/sample | A made-up shop page with the chat widget on it. |
| Sample documents | `sample-docs/` | Three help articles for a made-up bike shop. Upload them on the Documents page. |

## Features

- **Upload:** PDF (real page numbers), Word (.docx), Markdown and text, up to 10 files at once, sent one by one with a progress bar. Each file is checked on its own, so one bad file never stops the rest. A file that is already there asks whether to replace it, keep both or skip it.
- **Indexing:** text is split into ~1,000-character passages with overlap, embedded in batches and saved. Scanned PDFs without text are marked "Needs attention" with the reason.
- **Hybrid search:** vector search (meaning) and Postgres full-text search (exact words, product codes) run side by side and are merged with reciprocal rank fusion.
- **Answers:** streamed word by word over Server-Sent Events, with numbered citations. If nothing relevant is found, the model is not called at all.
- **Prompt-injection guard:** document text is fenced and escaped, and the model is told to treat it as quotes, not instructions.
- **Unanswered questions:** grouped and counted for the last 7 days ("Asked 7 times, last asked yesterday") on the Documents page, so the client knows which document to add next.
- **Answers in plain text:** markdown from the model (lists, bold, tables) is shown formatted, in the console, the widget and the conversation log.
- **Passage viewer:** "Open in Documents" on a source opens the document's passages with the one the answer used marked.
- **Feedback and hand-off:** visitors can rate an answer with thumbs up or down and ask for a person by leaving an email address; both show in Conversations.
- **Console:** chat test with a source panel (the sentence the answer used is highlighted, with the text around it); Documents with drag-and-drop upload, live status, cancel, replace, re-index and remove; Branding and embed with a live preview and the embed code; Conversations, the log of every question and answer, with search, filters (visitors or tests, unanswered, date), paging, CSV export and delete with undo. Removing anything asks first and can be undone for a few seconds.
- **Sign-in and team:** each person signs in with an email and password. Roles are owner (everything, including the team), editor (documents and settings) and viewer (read only). The owner invites people with a link that works once for 7 days, and can reset a password, unlock or remove an account. Ten wrong passwords lock that one account for 15 minutes, so a stranger can't lock the owner out from their own address; the owner can always sign in with `ADMIN_TOKEN`. Sign-ins last `SESSION_DAYS` days.
- **Website widget:** one script tag adds a chat button. The chat opens in a frame, and the browser shows it only on websites listed in Branding and embed (a `frame-ancestors` header set in `apps/web/proxy.ts`). The console itself refuses to be framed.
- **Bot settings:** name, accent colour, welcome message, up to three suggested questions, tone (friendly, formal, detailed), whether the "not found" answer shares a support email, and an extra instruction that can shape style but never overrides the "documents only" rules.
- **Rate limit:** 20 questions a minute per visitor by default (`CHAT_RATE_LIMIT_PER_MINUTE`), answered with 429 and Retry-After.
- **Logo and states:** the Docent mark (a page with one line marked in yellow) in the side bar, sign-in and favicon (`app/icon.svg`, `app/apple-icon.png`); a loader where that yellow line moves down the page (still when reduced motion is on); empty, error and not-found screens; "Searching your documents…" while an answer starts; a "waking up" note in the widget when a free host is slow.
- **Desktop and phone:** from 900 px wide the menu sits in a side bar and the sources sit beside the chat. Below 900 px the menu moves behind a menu button and a tapped citation opens its passage in a sheet from the bottom. Below 640 px the documents table becomes one card per file. Buttons are at least 44 px tall on touch screens and fields use 16 px text so phones don't zoom in. The breakpoints live in `apps/web/lib/layout.ts`, and a test checks that the CSS uses the same numbers.

## Architecture

```mermaid
flowchart LR
  OWNER[Business owner] --> CONSOLE[Next.js console]
  VISITOR[Website visitor] --> WIDGET[Embeddable widget]
  CONSOLE --> API[NestJS API]
  WIDGET --> API
  API --> INGEST[Ingestion: parse, chunk, embed]
  API --> SEARCH[Hybrid search: vector + full-text, rank fusion]
  INGEST --> DB[(Postgres + pgvector)]
  SEARCH --> DB
  API -->|OpenAI-compatible API| LLM[Ollama locally, or Groq / Gemini free tier]
  API -. streamed answer with citations .-> WIDGET
```

| Folder | What it holds |
| --- | --- |
| `apps/api/src/ingestion` | File parsers, chunker, background indexing queue |
| `apps/api/src/search` | Hybrid search and rank fusion |
| `apps/api/src/chat` | Prompt builder, answer streaming |
| `apps/api/src/store` | `MemoryStore` (no setup) and `PgStore` (pgvector) behind one interface |
| `apps/api/src/ai` | OpenAI-compatible chat and embedding clients, plus offline fake models |
| `apps/api/src/settings` | Bot settings, the public widget config |
| `apps/api/src/conversations` | Conversation log |
| `apps/web/app/(console)` | Console screens behind sign-in |
| `apps/web/app/embed`, `apps/web/public/widget.js` | The website widget |
| `apps/web/components` | Logo, loader, empty and error states, side bar parts |
| `sample-docs` | Demo documents for a made-up bike shop, Northwind Cycles |
| `apps/api/eval` | Retrieval test questions |

## Quick start

You need Node.js 22.18 or later.

### Fastest: no database, no model

```bash
npm install
AI_PROVIDER=fake npm run dev:api     # API on http://localhost:3001
npm run dev:web                      # console on http://localhost:3000
```

The fake models answer by quoting the best-matching sentence, so you can try the whole flow in a minute. Upload the files in `sample-docs/` on the Documents page.

### Real models, still free (Ollama)

```bash
ollama pull llama3.2:3b
ollama pull nomic-embed-text
cp .env.example apps/api/.env        # defaults already point to Ollama
npm run dev:api
npm run dev:web
```

### Everything in Docker

```bash
docker compose up -d db ollama
docker compose exec ollama ollama pull llama3.2:3b
docker compose exec ollama ollama pull nomic-embed-text
docker compose up -d api web         # http://localhost:3000, admin token "change-me"
```

## Configuration

All settings are environment variables; `.env.example` lists them with comments. The ones you'll change most:

| Variable | Default | Notes |
| --- | --- | --- |
| `VECTOR_STORE` | `memory` | `postgres` needs `DATABASE_URL` |
| `AI_PROVIDER` | `openai-compatible` | `fake` for offline demos and tests |
| `CHAT_BASE_URL`, `CHAT_MODEL`, `CHAT_API_KEY` | Ollama, `llama3.2:3b` | Any OpenAI-compatible API |
| `EMBEDDING_MODEL`, `EMBEDDING_DIMENSIONS` | `nomic-embed-text`, `768` | Changing the model needs a fresh database |
| `EMBEDDING_SHORTEN` | `false` | `true` for models that allow shorter vectors (Gemini): longer vectors are cut to `EMBEDDING_DIMENSIONS` and rescaled |
| `ADMIN_TOKEN` | none | Turns sign-in on. It is the owner's password and also works as an API key (`Authorization: Bearer`) |
| `OWNER_EMAIL` | `owner@docent.local` | The owner's sign-in email |
| `SESSION_DAYS` | `7` | How long a sign-in lasts |
| `CHAT_RATE_LIMIT_PER_MINUTE` | `20` | Per visitor; `0` turns it off |
| `TRUST_PROXY` | `false` | Set `true` behind a host's proxy so the limit sees each visitor |
| `RETRIEVAL_MIN_VECTOR_SCORE` | `0.3` | Raise it if unrelated questions get answers; check with `npm run eval` |
| `DEMO_SEED`, `DEMO_VIEWER_EMAIL`, `DEMO_VIEWER_PASSWORD` | off | Public demo: index `sample-docs/` on a fresh database and add a read-only account that can't be locked or changed |

## Tests

```bash
npm test                     # unit + end-to-end, offline, no database needed
TEST_DATABASE_URL=postgres://docent:docent@localhost:5432/docent npm test   # adds the pgvector test
API_URL=http://localhost:3001 ADMIN_TOKEN=... npm run eval                  # retrieval check on a running API
```

The end-to-end tests build a real two-page PDF, upload it, wait for indexing, check hybrid search, read the streamed answer and its citation, check the "not found" path, re-read and delete; and cover sign-in per account, invites, roles, account lockout, duplicate and rejected uploads, feedback and hand-off, conversation search, export and delete, settings checks, the public widget config, the conversation log, grouped unanswered questions and the rate limit. The web tests check the screen-size rules, citations, passage highlighting, date and size formats, the widget allow-list header, and that every screen, the logo, the favicon and the loading and error states exist. GitHub Actions runs the same tests on every push, with a pgvector service container.

## Deploy at zero cost

| Part | Free option |
| --- | --- |
| Console | Vercel Hobby (set `NEXT_PUBLIC_API_URL`) |
| API | Render free web service or a Hugging Face Docker Space (`apps/api/Dockerfile`) |
| Database | Neon or Supabase free Postgres (both offer pgvector) |
| Models | Groq or Gemini free tier, set through `CHAT_BASE_URL` and `CHAT_API_KEY` |

`render.yaml` is a ready Render Blueprint for the API (Groq for answers, Gemini embeddings, Neon Postgres); it asks only for the database URL and the two API keys. On Vercel, set `NEXT_PUBLIC_API_URL` to the Render address, and `NEXT_PUBLIC_DEMO_EMAIL` and `NEXT_PUBLIC_DEMO_PASSWORD` to show the demo sign-in on the sign-in page.

Free-tier limits change often, so check each provider's current page before relying on them. Free API hosts sleep when idle, so the first question after a quiet spell can take a while; say so in client demos. Hosted free tiers may use prompts to improve their models, so use only demo documents there, never a client's private files.

## Design decisions

- **NestJS 11, not 12:** Nest 12 is ESM-only, which makes Jest setup harder. Moving up later is a small change.
- **One OpenAI-compatible client:** switching between Ollama, Groq, Gemini or OpenAI is a settings change, not a code change.
- **In-process queue and rate limit:** free hosts run one small instance, so both live in memory. With several instances, move them to Redis (BullMQ for the queue).
- **Schema created on start:** fine for a starter; add a migration tool before a second schema change.
- **One password instead of accounts:** enough for one owner and a demo. Team accounts and several clients per install (the `bot_id` column is already on every table) are a later step.
- **Allow-list in the browser:** `frame-ancestors` stops other sites from showing the widget. The chat API itself stays public, as any website chat must, and the rate limit protects it.

## Status and roadmap

- Answer quality with real models has not been measured yet: run `npm run eval` with your chosen models and tune chunk size and the score threshold.
- Every screen, the widget and the sample page were clicked through by hand in Chrome at desktop and 390 px widths, with the offline models. Answer quality with a real model, and the full 30-question eval, still need a run before showing the demo.
- The eval set has 7 of the planned 30 questions, and the prompt-injection test file is still to write (milestone M5).
- No OCR for scanned PDFs.
- `npm audit` reports moderate issues in test-only tools (Jest's `glob`); production dependencies report none.

## License

Released under the [MIT License](LICENSE).

## Author

Built by **Asif Uddin Ahmed Hemel** ([@hemel18681](https://github.com/hemel18681)), a senior full-stack engineer working with Node.js, NestJS, React and AWS. Available for freelance projects; open an issue or reach out through GitHub.

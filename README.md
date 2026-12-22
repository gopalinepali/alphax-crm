# AlphaX CRM — AI-powered multi-tenant CRM

Find local businesses on Google Maps, let AI qualify and rank them against your
ideal customer profile (with reasons), and work them through a shared sales
pipeline.

| | |
|---|---|
| **Frontend** | React 18 + TypeScript, Vite, TailwindCSS, Zustand, React Router |
| **Backend** | Node.js 20, Express 5 + TypeScript, Zod validation, JWT auth |
| **Data** | PostgreSQL 16 (Prisma ORM + migrations) |
| **Async** | Redis 7 + BullMQ (queues, workers, retries, backoff) |
| **AI** | OpenAI (`gpt-4o-mini` by default) with a deterministic offline fallback |
| **Discovery** | Google Places API (New) Text Search, with a deterministic mock fallback |

---

## Quick start

```bash
docker compose up --build
```

Then open **http://localhost:8080**.

No `.env` is needed: every setting has a working default. Without API keys the
app runs fully offline using the **heuristic scorer** and the **mock Places
provider**, so every feature can be evaluated. To use the real services:

```bash
cp .env.example .env
# set OPENAI_API_KEY and/or GOOGLE_PLACES_API_KEY
docker compose up --build
```

`GET http://localhost:4000/api/health` shows which providers are active.

### Test credentials

Password for every account: **`Password123!`** (one-click buttons are on the sign-in page).

| Organization | Email | Role |
|---|---|---|
| Acme Growth Agency | `admin@acme.test` | Admin |
| Acme Growth Agency | `manager@acme.test` | Manager |
| Acme Growth Agency | `rep@acme.test`, `rep2@acme.test` | Sales rep |
| Globex Solutions | `admin@globex.test` | Admin |
| Globex Solutions | `rep@globex.test` | Sales rep |

Sign in as Acme and Globex in two browsers to see tenant isolation. You can also
create a brand-new organization from **Create an organization**.

### Running the tests

```bash
docker compose --profile test run --rm api-test
```

This runs the 24 unit tests and the 12 integration tests against the real Postgres in the stack.
Locally: `cd api && npm ci && npm test` runs the unit tests; no database is needed.

| Suite | What it proves |
|---|---|
| `tenancy.int.test.ts` | Cross-tenant reads, writes, notes, bulk updates and assignment are impossible (404, not 403). Role rules are enforced. Deactivated users are locked out immediately. 8 concurrent inserts of the same business create exactly one lead. Phone/domain soft de-dup works. The same business is *not* a duplicate across tenants. |
| `openai.test.ts` | 429/5xx/network errors are retryable. 4xx, invalid JSON and out-of-range output are fatal. The final attempt falls back to the heuristic. The tier is always derived from the score. |
| `heuristic.test.ts` | The scoring rules, bounds and tiers, and that an ICP change actually changes scores. |
| `enrich.test.ts`, `mockPlaces.test.ts` | Normalisation and dedupe keys, deterministic pagination, and the duplicate-listing fixture. |

---

## A 3-minute tour

1. **Dashboard:** lead totals, hot leads, average AI score, win rate, leads per day, quality mix, pipeline funnel, top open leads and recent activity.
2. **Discovery → New campaign** (manager or admin): e.g. *gym* in *Denver*, keyword *fitness*. The card shows live discovery and AI-scoring progress, plus found, new and duplicate counts. **Re-run** the same campaign: everything comes back as a duplicate and no API calls are made (cached).
3. **Leads:** search, filter (tier, stage, owner, campaign, score, website) and sort. Select rows to bulk-assign or bulk-move stage.
4. **Lead detail:** AI score with reasoning and positive or negative factors, stage, owner, notes and an activity timeline. **Draft outreach email** generates a personalised email (AI feature), which you can save to the lead's notes.
5. **Pipeline:** a drag-and-drop kanban with optimistic updates. Reps see a "My leads" view and cannot move other reps' leads.
6. **Ideal customer:** edit the criteria, or use **Generate with AI** from a plain-English description. Saving bumps the ICP version and re-evaluates every lead in the background. Leads show a "stale" indicator until they are re-scored.
7. **Team** (admin): add members, change roles, and deactivate (this immediately revokes access and unassigns their leads).

---

## Project layout

```
docker-compose.yml        postgres, redis, api, worker, web (+ api-test profile)
api/
  prisma/                 schema + SQL migrations
  src/
    app.ts, server.ts     Express app / HTTP entrypoint
    worker.ts             BullMQ workers entrypoint (same image, different command)
    routes/               auth, users, icp, campaigns, leads, dashboard
    jobs/                 discovery, scoring, rescore processors
    discovery/            Google Places + mock provider, enrichment, dedupe keys
    ai/                   OpenAI client, scoring, outreach, ICP suggestion, heuristic
    lib/                  prisma, redis cache, distributed rate limiter, errors
    middleware/           JWT auth + RBAC, error handling
    seed.ts               idempotent demo data
  test/                   vitest unit + integration tests
web/
  src/pages/              Dashboard, Leads, LeadDetail, Pipeline, Campaigns, Icp, Team, Auth
  src/store/              Zustand stores (auth, lead filters, toasts)
  nginx.conf              serves the SPA and proxies /api (same origin)
docs/ARCHITECTURE.md      diagram, key decisions, trade-offs, limitations
```

## Local development without Docker

```bash
docker compose up postgres redis -d
cd api && npm ci
DATABASE_URL=postgresql://crm:crm@localhost:5433/crm npx prisma migrate deploy
DATABASE_URL=postgresql://crm:crm@localhost:5433/crm npx tsx src/seed.ts
DATABASE_URL=postgresql://crm:crm@localhost:5433/crm npm run dev          # API on :4000
DATABASE_URL=postgresql://crm:crm@localhost:5433/crm npm run dev:worker   # workers
cd ../web && npm ci && npm run dev                                         # UI on :5173
```

Redis is not published to the host by default. Add `ports: ["6379:6379"]` to the
`redis` service for this setup.

## Design, decisions and limitations

See **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** for:

- the architecture diagram
- the job flow
- how tenancy, concurrency, retries, rate limits and API costs are handled
- assumptions and trade-offs
- incomplete features and next steps

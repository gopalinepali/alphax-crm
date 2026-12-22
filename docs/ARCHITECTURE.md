# Architecture & key decisions

## Diagram

```mermaid
flowchart LR
  subgraph Browser
    UI[React SPA<br/>Zustand · Tailwind]
  end

  subgraph web[web · nginx]
    STATIC[static assets]
    PROXY[/api reverse proxy/]
  end

  subgraph api[api · Express]
    AUTH[JWT auth + RBAC<br/>tenant from token]
    ROUTES[routes: leads, campaigns,<br/>icp, users, dashboard]
    SYNCAI[sync AI: outreach draft,<br/>ICP suggestion]
  end

  subgraph worker[worker · BullMQ, horizontally scalable]
    DISC[discovery processor]
    SCORE[scoring processor]
    RESCORE[rescore sweep]
  end

  PG[(PostgreSQL<br/>tenant-scoped tables)]
  RD[(Redis<br/>queues · cache · rate-limit windows)]
  GP[[Google Places API]]
  OAI[[OpenAI API]]

  UI -->|HTTPS| STATIC
  UI -->|/api| PROXY --> AUTH --> ROUTES
  ROUTES --> PG
  ROUTES -->|enqueue| RD
  SYNCAI --> OAI
  RD -->|jobs| DISC & SCORE & RESCORE
  DISC -->|rate-limited, cached| GP
  DISC -->|insert ON CONFLICT DO NOTHING| PG
  DISC -->|enqueue new leads| RD
  SCORE -->|rate-limited, cached| OAI
  SCORE --> PG
  RESCORE -->|page through stale leads| PG
  RESCORE -->|bulk enqueue, low priority| RD
```

### Campaign lifecycle

```mermaid
sequenceDiagram
  participant U as User
  participant A as API
  participant Q as Redis/BullMQ
  participant W as Worker
  participant G as Places
  participant O as OpenAI
  U->>A: POST /campaigns
  A->>Q: add discover job (jobId = campaign + run)
  A-->>U: 201 (PENDING)
  W->>Q: take discover job
  W->>W: claim campaign (PENDING→DISCOVERING, atomic)
  loop each page until maxResults / no token / cancelled
    W->>G: searchText (rate limit + 24h cache)
    W->>W: enrich + normalise + dedupe key
    W->>W: insert lead ON CONFLICT DO NOTHING
    W->>W: update progress counters (recomputed from DB)
  end
  W->>Q: addBulk score jobs (jobId = lead + ICP version)
  W->>W: DISCOVERING→SCORING
  par for each lead (concurrency N, across replicas)
    W->>O: score (rate limit + cache by input hash)
    W->>W: save score, reasoning, factors; activity
  end
  W->>W: last lead scored → SCORING→COMPLETED
  U->>A: GET /campaigns/:id (polled every 2.5s)
```

## Key decisions

### Multi-tenancy: a shared schema with an `organizationId` on every row
- Every tenant-owned table carries `organizationId`, which is indexed and leads every composite index.
- The tenant id always comes from the authenticated user's **database row**. The JWT is cross-checked on each request, and request input is never trusted for it.
- Every query in the routes filters on it. Single-record lookups use `findFirst({ id, organizationId })`, so another tenant's id returns **404, not 403**, and existence is not leaked.
- Writes that take ids from the client (such as bulk updates) first resolve which ids belong to the tenant.
- The integration suite tests this directly.
- *Why not schema-per-tenant or row-level security?* A shared schema is the simplest to operate and migrate at this stage. Postgres RLS is the natural next step for defence in depth (see Improvements).

### Authentication and RBAC
- Short-lived JWTs (12h).
- The user is re-read on every request, so deactivation and role changes apply immediately.
- Passwords use bcrypt. Credential endpoints are rate-limited, and login does not reveal whether an email exists.
- **Roles:**
  - **Admin:** everything, including users.
  - **Manager:** campaigns, ICP, assignment and bulk actions.
  - **Sales rep:** works leads assigned to them. They can claim unassigned leads but cannot take or reassign other reps' leads.
- An organization can never lose its last active admin.

### Asynchronous processing (BullMQ on Redis)
- Discovery and scoring are slow and depend on external APIs, so they run in a **separate worker process**. It is the same image with a different command, so it scales independently: `docker compose up --scale worker=3`.
- There are three queues:
  - `lead-discovery`: one job per campaign run.
  - `lead-scoring`: one job per lead and ICP version.
  - `lead-rescore`: a sweep that fans out scoring jobs at low priority, so fresh campaign leads are scored first.
- Graceful shutdown lets in-flight jobs finish. BullMQ's stalled-job detection recovers jobs from a crashed worker.

### Idempotency and duplicate processing
| Risk | Mitigation |
|---|---|
| Same job enqueued twice (double click, retried request, overlapping sweeps) | Deterministic BullMQ `jobId`s: `score-{lead}-v{icpVersion}`, `rescore-{org}-v{version}` |
| Same campaign picked up twice | Atomic status claim (`updateMany ... WHERE status IN (...)`); terminal campaigns are skipped |
| Duplicate delivery of a scoring job | Skipped if the lead is already `SCORED` for the current ICP version |
| Two workers inserting the same business | `UNIQUE (organizationId, dedupeKey)` + `INSERT ... ON CONFLICT DO NOTHING` |
| Same business under two place ids | Soft match on normalised phone or website domain within the tenant |
| Retried discovery double-counting progress | Counters are recomputed from the DB (`count(leads created in this run)`), not incremented |
| Two users editing the same lead | Optimistic concurrency on `updatedAt` → 409, and the UI reloads |

### Retries, failures and rate limits
- **Retries:** 4 attempts with exponential backoff.
  - Errors are classified: OpenAI and Places 429, 5xx, timeouts and network errors are retried.
  - 4xx errors (such as a bad key) and invalid output are not retried. Discovery throws BullMQ's `UnrecoverableError`, so the campaign fails fast with a readable error.
- **Graceful degradation:** if the AI keeps failing, the **final attempt falls back to the heuristic score** (`provider = heuristic-fallback`, shown in the UI). A lead is never stuck unscored because of an outage.
- **Partial discovery failures:** leads found before a failure are kept and scored. The campaign can be re-run, and duplicates are skipped.
- **Rate limits:** a **Redis fixed-window limiter** shared by all worker replicas (`PLACES_RATE_LIMIT_PER_SEC`, `AI_RATE_LIMIT_PER_MIN`). Adding workers increases throughput up to the quota but never past it. Jobs wait for a slot instead of failing.
- **The API itself:** per-user request limits, with tighter limits on the auth endpoints.

### Third-party cost and performance
- **Places:**
  - The field mask requests only the fields we store; the mask decides the billing SKU.
  - Results are capped per campaign (`maxResults` ≤ 60).
  - Each page is **cached in Redis for 24h** by query, so a re-run or another tenant's identical search costs nothing.
- **OpenAI:**
  - `gpt-4o-mini` in JSON mode with a small, structured prompt and capped output tokens.
  - Each score is **cached by a hash of the lead and ICP criteria** (7 days), so re-scoring unchanged inputs is free.
  - The re-evaluation sweep only targets leads that are stale for the current ICP version.
- **Frontend polling** pauses when the tab is hidden.

### AI design
- **Scoring:**
  - A rule-based pre-assessment ("signals") is computed first and passed to the model as evidence. The model returns a score, reasoning and 3–6 factors, validated with Zod.
  - The tier is **derived from the score** so the two can never disagree.
  - The same heuristic is the offline scorer and the fallback, so behaviour is consistent with or without a key.
- **Prompt injection:** business names, descriptions and websites are untrusted. The system prompt says so, the output is schema-validated and clamped, and AI output is only ever displayed or stored, never executed or used to authorise anything.
- **AI features beyond the brief:**
  1. **Outreach email drafts**, personalised from the lead, the ICP and the score reasoning, with a choice of tone. They can be saved to the lead's notes.
  2. **ICP generation** from a plain-English description of the business.
  3. **Score explanations** as structured positive, negative and neutral factors, not just prose.

### Frontend
- **Zustand** holds auth (the token is persisted) and the lead-list filters, which persist so the list survives navigating to a lead and back. Toasts also live there.
- Server data is fetched with a tiny `useFetch` hook rather than a client cache library. That is enough at this size.
- **Optimistic updates:** the pipeline drag-and-drop updates instantly and rolls back if the server refuses.
- nginx serves the SPA and proxies `/api` on the same origin, so there is no CORS in production and the API port can stay private.

## Assumptions
- A user belongs to exactly one organization, and emails are globally unique.
- "Permitted data sources" means the Google Places API under its terms, plus, **opt-in** (`ENRICH_FETCH_WEBSITES=true`), the title and meta description of the business's own public homepage. There is no scraping beyond that, and nothing from sites that require login.
- Without a Places key, the mock provider returns realistic, **deterministic** businesses per query, so dedupe and re-runs can be demonstrated. It also contains two deliberate "same business, different place id" cases.
- Seeded leads are scored with the heuristic at boot, so first start makes no API calls and costs nothing. Campaigns created in the UI go through the real queue and AI path.

## Trade-offs
- **Polling instead of WebSockets/SSE for progress:**
  - Polling is simpler, stateless and works through any proxy.
  - The cost is a few requests per second per open campaign page.
  - SSE backed by BullMQ `QueueEvents` would be the upgrade.
- **Offset pagination:** fine at the expected scale, with a stable sort by `id` as a tiebreak. Keyset pagination would suit very large tenants.
- **In-memory HTTP rate-limit store:** per API instance. A multi-instance deployment should use `rate-limit-redis`. The third-party limiter is already Redis-backed.
- **JWT in localStorage:** simple for a SPA. An httpOnly cookie with CSRF protection is more resistant to XSS.
- **ILIKE search:** good enough here. Postgres full-text search or `pg_trgm` indexes would scale better.

## Limitations and incomplete features
- No email sending or inbox integration. Outreach drafts are copied or saved to notes.
- No password reset or email invitation flow. Admins set a temporary password.
- Campaign search is text plus location. There is no radius or map picker, and Places text search caps out at 60 results per query.
- No custom pipeline stages per organization (they are a fixed enum).
- No audit-log export. Activity history is per lead and per campaign.
- Frontend has no automated tests; the critical behaviour (isolation, RBAC, dedupe and AI failure handling) is covered server-side.

## Potential improvements
- **Postgres row-level security**, with `SET app.org_id` per transaction, as a second wall behind application filtering.
- **SSE** for live progress. A Bull Board admin UI for queue inspection.
- **More enrichment** (company size, tech stack, social profiles) from licensed providers, with per-tenant cost budgets and usage metering.
- **Batch scoring** (several leads per LLM call) or OpenAI's Batch API for large re-evaluations, for roughly 50% lower cost.
- **Embedding-based similarity:** "find more leads like my won deals".
- **Learning from outcomes:** calibrate scores against won or lost history.
- **Observability:** OpenTelemetry traces across API → queue → worker, Prometheus metrics for queue depth, latency and AI cost.
- **Frontend:** Playwright end-to-end tests for the core flows.

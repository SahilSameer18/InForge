# Engineering DevLog & Architecture Decision Records (ADR)

**Project:** InForge  
**Author:** Sahil Sameer Siddique  
**Tech Stack:** React 19 · Express 5 · PostgreSQL (Prisma) · Redis + BullMQ · Google Cloud Pub/Sub · Gemini 3.5 Flash lite 
**Repository Architecture:** Client/Server Decoupled (`/client` + `/server`)  

---

## 📑 Milestone Index

- [Entry 0.1: Project Inception & Technical Specification Baseline](#entry-01-project-inception--technical-specification-baseline)
- [Step 1.1: Database Schema Migration & Prisma Initialization](#step-11-database-schema-migration--prisma-initialization)
- [Step 1.2: Server Core, Environment Validation & Centralized Error Handler](#step-12-server-core-environment-validation--centralized-error-handler)
- *[Upcoming] Step 1.3: AES-256-GCM Cryptographic Token Vault*
- *[Upcoming] Step 1.4: Google OAuth 2.0 Consent & Session Management*

---

## 📝 Entry Template (For Future Steps)

```markdown
### [Step X.Y] Feature / Milestone Title
- **Date:** YYYY-MM-DD
- **Target Component:** `server/...` or `client/...`
- **What Was Built:** Brief bullet points of new services, endpoints, or UI views.
- **Core Logic & Implementation Details:**
  - Code mechanics, algorithms used, database queries executed.
- **Architectural Decisions & Trade-offs (Why this way?):**
  - *Decision:* Choice made (e.g. why BullMQ instead of pg-boss, or AES-256-GCM vs CBC).
  - *Trade-off / Alternative:* What was rejected and why.
- **Edge Cases Handled:**
  - Network timeouts, rate-limiting, expired credentials, concurrency races.
- **Verification & Test Results:**
  - How this step was tested and confirmed working.
- **Status:** In Progress ⏳ / Completed & Verified ✅
```

---

## 🪵 Development Log Entries

### Entry 0.1: Project Inception & Technical Specification Baseline
- **Date:** 2026-09-16
- **Target Component:** Project Architecture & Documentation Root
- **What Was Built:**
  - Authored comprehensive **Product Requirements Document ([PRD.md](file:///c:/Users/HP/Desktop/InForge/PRD.md))** defining personas, functional breakdown (Parts 1–4), fail-closed philosophy, and success metrics.
  - Authored **Software Requirements Specification ([REQUIREMENTS.md](file:///c:/Users/HP/Desktop/InForge/REQUIREMENTS.md))** detailing system topology, unified API response contract, complete 10-model Prisma database schema, and AES-256-GCM cipher specs.
  - Configured git safety guards ([.gitignore](file:///c:/Users/HP/Desktop/InForge/.gitignore)) preventing secret and `node_modules` leakage.
  - Created standardized environment variable templates ([.env.example](file:///c:/Users/HP/Desktop/InForge/.env.example) and [server/.env.example](file:///c:/Users/HP/Desktop/InForge/server/.env.example)).
  - Initialized backend Node.js module environment in `server/` with Express 5, CORS, and Nodemon.

- **Architectural Decisions & Trade-offs:**
  - *Decision: Standalone Express 5 Server vs Next.js Monolith.*
    - *Rationale:* Next.js serverless functions freeze/terminate after 10–30 seconds and cannot support persistent BullMQ worker loops, Pub/Sub webhook listeners, or background Redis connections required for Part 3. A persistent Node.js process is mandatory.
  - *Decision: PostgreSQL (Prisma) as System of Record, Redis as Ephemeral Queue.*
    - *Rationale:* Guaranteed ACID transactions for Gmail `historyId` cursor updates. If Redis is restarted or evicted, no sync state is lost because cursors are stored in PostgreSQL.
  - *Decision: Two-Tier Classification Model (Tier-1 Deterministic + Tier-2 AI).*
    - *Rationale:* Over 65% of email volume (newsletters with `List-Unsubscribe`, shipping notices) can be categorized using zero-cost regex and header inspection, slashing Gemini API usage and latency.
  - *Decision: Multi-Model AI Quota Tiering (Flash Lite 500 RPD vs Standard Flash 20 RPD).*
    - *Rationale:* Live Google AI Studio quota analysis reveals standard Flash models (`gemini-2.5-flash`, `gemini-3.5-flash`) have a strict 20 RPD limit. By designating `gemini-3.5-flash-lite` (500 RPD, 15 RPM) as primary and `gemini-3.1-flash-lite` (500 RPD) as hot fallback, we unlock 1,000 daily AI classifications (25x increase), while reserving `gemini-3.5-flash` strictly for high-reasoning Reply Radar drafts.

- **Edge Cases Identified for Implementation:**
  - Gmail API `historyId` expiration (>30 days since last sync) $\rightarrow$ Handled by fallback to full delta fetch rather than failing.
  - Google Cloud Pub/Sub at-least-once delivery duplicates $\rightarrow$ Handled by SHA-256 notification fingerprints and idempotent DB upserts.
  - Concurrent approval clicks in multi-tab UI $\rightarrow$ Handled via atomic database conditional updates (`UPDATE ... WHERE status = 'PROPOSED'`).

- **Status:** Completed & Verified ✅

---

### Step 1.1: Database Schema Migration & Prisma Initialization
- **Date:** 2026-09-17
- **Target Component:** `server/prisma/`, `server/src/lib/prisma.js`
- **What Was Built:**
  - Applied initial migration `20260916185713_init` on Neon PostgreSQL (`neondb`), provisioning 10 consolidated tables (`User`, `EmailAccount`, `EmailRecord`, `SyncState`, `EmailClassification`, `SafetyPolicy`, `ActionProposal`, `AuditLog`, `UnsubscribeRequest`, `SenderProfile`, `InboxHealthReport`).
  - Added compound database indexes on `EmailRecord` for performant inbox queries (`[accountId, receivedAt(sort: Desc)]`, `[accountId, category]`, `[accountId, senderDomain]`).
  - Wired `ws` package into Neon serverless adapter (`neonConfig.webSocketConstructor = ws`) inside `server/src/lib/prisma.js` to ensure reliable WebSocket transport in Node.js.
  - Generated Prisma Client v7.9.1 with full JavaScript/TypeScript typings.

- **Architectural Decisions & Trade-offs (ADRs):**
  - *ADR 1.1.1: Decoupled Prisma 7 Datasource Configuration.*
    - *Decision:* Omit `url = env("DATABASE_URL")` from `prisma/schema.prisma` and configure connection resolution strictly via `prisma.config.ts` (`url: process.env["DIRECT_URL"] || process.env["DATABASE_URL"]`).
    - *Rationale:* Prisma 7 deprecates `url` in schema files when running with driver adapters and migration configs. Fallback ensures migration scripts execute cleanly when `DIRECT_URL` is omitted.
  - *ADR 1.1.2: Phantom Queue Addition Safety via Deterministic BullMQ Job IDs.*
    - *Decision:* Enforce `jobId: payload.idempotencyKey` on all `queue.add()` calls within `enqueueWithTimeout()`.
    - *Rationale:* JavaScript's `Promise.race` cannot abort in-flight TCP writes to Redis. If `queue.add()` is delayed beyond the 2000ms SLA, the client receives HTTP 503 while the job completes in the background. BullMQ's deterministic `jobId` deduplication guarantees that subsequent client retries are safe, idempotent no-ops.
  - *ADR 1.1.3: Confirmed Unsubscribe Assistant Specification Alignment.*
    - *Decision:* Formally retained `UnsubscribeRequest` and added `FR-3.5` to `PRD.md` with dedicated async workers.
    - *Rationale:* Newsletter unsubscription via `List-Unsubscribe` headers is a pillar feature of InForge; harmonizing PRD, SRS, and folder structure prevents post-V1 architectural drift.

- **Status:** Completed & Verified ✅

---

### Step 1.2: Server Core, Environment Validation & Centralized Error Handler
- **Date:** 2026-09-17
- **Target Component:** `server/src/app.js`, `server/server.js`, `server/src/config/env.js`, `server/src/utils/response.js`, `server/src/middlewares/errorHandler.middleware.js`
- **What Was Built:**
  - Built Zod environment validation (`server/src/config/env.js`) with fail-fast parsing on application boot for core ports, URLs, database keys, and secrets.
  - Implemented standard response utility (`server/src/utils/response.js`) strictly enforcing the unified `{ success: true, message, data }` and `{ success: false, message, errors }` format across all endpoints.
  - Built centralized global error handler middleware (`server/src/middlewares/errorHandler.middleware.js`) intercepting Zod schema validation errors, Prisma known request codes (P2002 duplicate constraints, P2025 not found), and custom operational `AppError` exceptions without exposing internal database metadata or stack traces.
  - Assembled Express 5 application (`server/src/app.js`) with CORS (credentials enabled for client), cookie-parser, and JSON parsers.
  - Created production healthcheck endpoint (`GET /api/health`) that runs an active `SELECT 1` ping against Neon PostgreSQL to benchmark database latency and reporting uptime.
  - Configured graceful server bootstrapper (`server/server.js`) with `SIGINT` and `SIGTERM` cleanup handlers that close the HTTP server and gracefully disconnect the Prisma client.

- **Verification & Test Results:**
  - In-memory HTTP endpoint tests verified `GET /api/health` returns HTTP 200 with `{ success: true, message: "InForge API server is healthy and operational", data: { database: "connected", ... } }`.
  - Intentional route mismatch verified `404 Not Found` returns the unified envelope `{ success: false, message: "Route not found: ...", errors: [...] }`.

- **Status:** Completed & Verified ✅
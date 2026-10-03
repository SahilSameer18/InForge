# InForge — Phase 3: Async at Scale (Queues & Real-Time Sync) Execution Plan

This document is the **authoritative technical execution specification** for **Phase 3** of **InForge**. It details the distributed queue architecture, Redis resilience, BullMQ workers, cryptographic event idempotency, bounded exponential backoff with jitter, dead-letter queues (DLQ), Google Cloud Pub/Sub real-time push webhook ingestion, watch lease maintenance, confirmed unsubscribe automation, and the granular **8-Subphase Execution Plan**.

---

## 1. Core Principles & Phase Invariants

1. **The System of Record Invariant**:
   > *"PostgreSQL is the single source of truth. Redis and BullMQ are performance, rate-limiting, and queueing layers, never systems of record."*
   If Redis crashes, restarts, or evicts memory on a free tier, zero persistent email, account, or audit state is lost. The next sync cycle derives all state deterministically from PostgreSQL (`SyncState.lastHistoryId`).

2. **Decoupled Request-Worker Thread Boundary**:
   - HTTP requests must **never** execute long-running I/O, heavy ingestion batches, Gemini AI classification calls, or Gmail API batch mutations synchronously.
   - HTTP mutation/trigger endpoints enqueue a lightweight job in $<15\text{ ms}$, return `HTTP 202 Accepted` immediately, and let background workers process asynchronously.

3. **At-Least-Once Delivery to Exactly-Once Processing (Idempotency)**:
   - Google Cloud Pub/Sub guarantees at-least-once delivery; duplicate and out-of-order notifications are guaranteed to arrive.
   - Every background job carries a deterministic idempotency key (`SHA256(fingerprint)`). Duplicate job deliveries within the deduplication window are safe no-ops (`ACK`).

4. **Reliability & Backoff Policy**:
   - **Transient errors** (HTTP 429 rate limits, HTTP 503 service unavailable, socket timeouts) retry using **bounded exponential backoff with random jitter**:
     $$\text{delay} = \min(\text{BASE\_DELAY} \times 2^{\text{attempts}}, \text{MAX\_DELAY}) + \text{jitter}$$
   - **Permanent errors** (Safety Engine `DENY`, malformed schema, unauthorized tenant) are **fail-fast and NEVER retried**.
   - Repeatedly failing jobs transition to a **Dead-Letter Queue (DLQ)** after max attempts (3–5 retries) to prevent queue poisoning.

5. **Per-Account Concurrency Control**:
   - A single Gmail account must have at most **1 active sync worker** at any time to prevent racing `historyId` cursor collisions and avoid exhausting Google user-rate limits.

6. **Graceful Degradation & Circuit Breaking**:
   - If Redis becomes unreachable, read operations from PostgreSQL continue uninterrupted.
   - Enqueue operations fail fast with clean `HTTP 503 Service Unavailable` responses rather than hanging the Node.js event loop.
   - When Redis connectivity restores, workers reconnect automatically with capped backoff without requiring manual server restarts.

---

## 2. Distributed Queue Architecture

```
                       [ Incoming Traffic ]
            ┌───────────────────┴───────────────────┐
            ▼                                       ▼
  [ Client REST Requests ]               [ Google Cloud Pub/Sub ]
 (Sync now, Approve, Clean)               (Push change notification)
            │                                       │
            ▼                                       ▼
  [ Express 5 REST API ]                 [ POST /api/webhooks/gmail/pubsub ]
  (Fast enqueue in <15ms)                (Fast ACK HTTP 202 in <200ms)
            │                                       │
            └───────────────────┬───────────────────┘
                                ▼
                   [ Redis (Upstash / Local) ]
             (Job persistence, locks, rate limits)
                                │
    ┌──────────────┬────────────┼────────────┬──────────────┐
    ▼              ▼            ▼            ▼              ▼
[ sync-queue ] [ classify ] [ actions ] [ unsub-queue ] [ maint-queue ]
 (Delta sync)  (Gemini AI)  (Gmail mut)  (RFC 2369)     (Watch lease)
    │              │            │            │              │
    ▼              ▼            ▼            ▼              ▼
 [ Worker 1 ]   [ Worker 2 ] [ Worker 3 ] [ Worker 4 ]   [ Worker 5 ]
    │              │            │            │              │
    └──────────────┴────────────┼────────────┴──────────────┘
                                ▼
                     [ PostgreSQL (Neon DB) ]
                 (Immutable System of Record)
```

---

## 3. Dedicated Queues Specification

| Queue Name | Primary Responsibility | Concurrency | Retry Policy | Dead-Letter Strategy |
| :--- | :--- | :--- | :--- | :--- |
| **`sync`** | Initial backfill & incremental delta sync via Gmail `historyId`. | 1 per account (max 5 global) | 3 attempts, exponential backoff (2s, 4s, 8s) | Moves to DLQ; resets `SyncState.status = ERROR`. |
| **`classify`** | Tier-2 Gemini AI classification for `UNCATEGORIZED` messages. | 2 global (rate-limit safe) | 3 attempts, exponential backoff with jitter on 429/503 | Falls back to `UNCATEGORIZED` (fail-closed); DLQ alert. |
| **`actions`** | Approved Gmail label mutations (`ARCHIVE`, `LABEL`, `MARK_READ`). | 5 global | 3 attempts, backoff; **Never retry Safety DENY** | DLQ alert; proposal marked `FAILED`. |
| **`unsubscribe`**| RFC 2369 header unsubscription execution (mailto / http). | 2 global | 2 attempts; fail fast | DLQ alert; request marked `FAILED`. |
| **`maintenance`**| Proactive 5-day Gmail watch lease renewals and queue cleanup. | 1 global | 3 attempts, 10s delay | Logs error; retries next scheduled cycle. |

---

## 4. The 8-Subphase Execution Plan

---

### Subphase 3.1: Redis Infrastructure, Resilient Client & Graceful Degradation Circuit Breaker
- **Objective**: Establish the core Redis connection layer with automatic reconnection, error isolation, health metrics, and a fail-fast circuit breaker for Redis downtime.
- **Files Involved**:
  - `server/src/config/redis.js`
  - `server/src/utils/circuitBreaker.js`
  - `server/src/app.js` (Healthcheck probe update)
  - `scripts/tests/phase3/test-3.1-redis.js`
- **Key Deliverables**:
  - `ioredis` client configuration with `maxRetriesPerRequest: null` (required for BullMQ) and capped exponential backoff `retryStrategy`.
  - Non-crashing event listeners for `error`, `connect`, `ready`, `close`, `reconnecting`.
  - `withRedisFallback` circuit breaker utility: executes queue operations with a 1500ms timeout; immediately returns a structured `503` if Redis is offline while reads from PostgreSQL stay active.
  - Extended `/api/health` returning Redis connectivity state (`connected`, `reconnecting`, `offline`) and ping latency.
- **Verification**: Run `node scripts/run-tests.js --test=3.1` validating reconnection backoff, circuit breaker timeout, and non-crashing process resilience.

---

### Subphase 3.2: BullMQ Queue Scaffold & Multi-Worker Architecture
- **Objective**: Scaffold the 5 dedicated BullMQ queues, standard job options, and worker lifecycle manager with clean graceful shutdown.
- **Files Involved**:
  - `server/src/config/queue.config.js`
  - `server/src/workers/index.js`
  - `server/src/services/queue.service.js`
  - `scripts/tests/phase3/test-3.2-queues.js`
- **Key Deliverables**:
  - Centralized queue factory instantiating `syncQueue`, `classifyQueue`, `actionsQueue`, `unsubscribeQueue`, and `maintenanceQueue`.
  - Default job options: `removeOnComplete: { age: 86400, count: 1000 }`, `removeOnFail: { age: 604800, count: 5000 }`.
  - Worker lifecycle coordinator supporting graceful shutdown (`SIGTERM`, `SIGINT`) allowing active jobs up to 10 seconds to finalize before closing connections.
  - Unified queue management service providing queue depth inspection (`getWaitingCount`, `getActiveCount`, `getFailedCount`).
- **Verification**: Run `node scripts/run-tests.js --test=3.2` testing queue instantiation, job addition, worker job processing, and graceful shutdown lifecycle.

---

### Subphase 3.3: Async Delta Sync Pipeline & Per-Account Concurrency Control
- **Objective**: Move mailbox delta sync off the synchronous HTTP thread into the `sync` queue with per-account concurrency locking.
- **Files Involved**:
  - `server/src/workers/sync.worker.js`
  - `server/src/services/sync.service.js` (Queue adapter)
  - `server/src/controllers/sync.controller.js` (HTTP 202 Accepted response)
  - `scripts/tests/phase3/test-3.3-async-sync.js`
- **Key Deliverables**:
  - BullMQ `sync.worker.js` processing background mailbox delta ingestion using Gmail `historyId`.
  - Per-account concurrency control: uses BullMQ job grouping or Redis distributed mutex lock to ensure only 1 sync job runs per `accountId` at any moment.
  - Updated `POST /api/sync/manual`: validates account, enqueues `sync` job, and returns `HTTP 202 Accepted` with `{ jobId, status: "ENQUEUED" }` in $<20\text{ ms}$.
  - Live progress tracking via job progress events (`job.updateProgress(percent)`).
- **Verification**: Run `node scripts/run-tests.js --test=3.3` verifying asynchronous execution, HTTP 202 fast return, per-account mutex isolation, and cursor advancement.

---

### Subphase 3.4: Async Tier-2 AI Classification Queue & Rate Management
- **Objective**: Decouple Gemini AI classification from sync execution by queuing `UNCATEGORIZED` messages into an asynchronous classification pipeline.
- **Files Involved**:
  - `server/src/workers/classify.worker.js`
  - `server/src/services/gemini.service.js`
  - `server/src/services/classifier.service.js`
  - `scripts/tests/phase3/test-3.4-async-classify.js`
- **Key Deliverables**:
  - BullMQ `classify.worker.js` ingesting batches of newly synced `UNCATEGORIZED` emails.
  - Concurrency rate limiter on the worker (max 2 concurrent AI jobs) to protect against Gemini API 429 quota exhaustion.
  - Passes model output through the deterministic Safety Engine and writes `EmailClassification` + `ActionProposal` into PostgreSQL.
  - Fail-closed fallback: transient Gemini timeouts default to `decision: 'REQUIRE_APPROVAL'`, never halting the sync pipeline.
- **Verification**: Run `node scripts/run-tests.js --test=3.4` validating async classification, concurrency limits, Safety Engine integration, and fail-closed persistence.

---

### Subphase 3.5: Actions Queue, Cryptographic Idempotency & Reversible Execution
- **Objective**: Offload Gmail label mutations to a dedicated background queue governed by cryptographic idempotency keys.
- **Files Involved**:
  - `server/src/workers/actions.worker.js`
  - `server/src/services/actions.service.js`
  - `server/src/controllers/recommendations.controller.js`
  - `scripts/tests/phase3/test-3.5-async-actions.js`
- **Key Deliverables**:
  - BullMQ `actions.worker.js` executing approved mutations (`ARCHIVE`, `LABEL`, `MARK_READ`) off the request thread.
  - Cryptographic idempotency key: `idempotencyKey = SHA256(proposalId + actionType + userId)`.
  - Atomic deduplication: checks Redis `SETNX` / DB status before dispatching external Gmail API calls; duplicate jobs return safe `ACK`.
  - Atomic `AuditLog` snapshots preserving 1-click Undo reversibility.
  - Crash-safe claims: the Redis claim value carries the owning job id (`PROCESSING:<jobId>`), so a stalled-job redelivery of the SAME job resumes while a different job is a true duplicate. The final `PROPOSED/APPROVED -> EXECUTED` transition is a DB compare-and-swap inside the transaction (exactly one `AuditLog` per execution). Job payload identifiers are verified against the proposal's real owner; mismatches are permanent failures. A failed approve/enqueue releases the proposal back to `PROPOSED`.
- **Verification**: Run `node scripts/run-tests.js --test=3.5` testing asynchronous action execution, duplicate job suppression, and audit trail snapshot integrity.

---

### Subphase 3.6: Reliability Engine: Bounded Exponential Backoff, Jitter & Dead-Letter Queues (DLQ)
- **Objective**: Implement enterprise retry mechanics that distinguish transient network blips from permanent policy failures, routing exhausted jobs to a DLQ.
- **Files Involved**:
  - `server/src/utils/retryStrategy.js`
  - `server/src/services/dlq.service.js`
  - `server/src/controllers/dlq.controller.js`
  - `scripts/tests/phase3/test-3.6-retry-dlq.js`
- **Key Deliverables**:
  - Error classifier function:
    - Transient (`ECONNRESET`, `ETIMEDOUT`, HTTP 429, HTTP 503) $\rightarrow$ Retry with exponential backoff + random jitter.
    - Permanent (Safety Engine `DENY`, Zod validation error, 404, 401, genuine 403) $\rightarrow$ Non-retryable fail-fast. Google rate limits reported as HTTP 403 (`rateLimitExceeded`) are classified transient.
  - **Wiring (verified against real BullMQ 6.x):** retry policy is the shared `JITTER_BACKOFF` (`{ type: "jitter" }`) from `queue.config.js`, resolved by the worker option `settings.backoffStrategy` (singular; `backoffStrategies` is silently ignored). `createWorker()` converts permanent errors to `UnrecoverableError` so BullMQ never retries them, and dead-letters permanent failures on their first attempt.
  - Bounded jitter calculation: Prevents the "thundering herd" problem when upstream services recover.
  - Dead-Letter Queue (DLQ) service: inspects failed jobs, logs root causes, and exposes `GET /api/admin/queues/failed` and `POST /api/admin/queues/failed/:queue/:id/retry`. **Admin-only:** routes sit behind `authMiddleware` + `requireAdmin` (`ADMIN_EMAILS` allowlist, fail-closed when empty); queue names and job ids are validated against the fixed queue set before any queue is touched.
- **Verification**: Run `node scripts/run-tests.js --test=3.6` testing backoff math, permanent failure rejection, and DLQ capture.

---

### Subphase 3.7: Google Cloud Pub/Sub Real-Time Push Webhook & Fast Acknowledgment
- **Objective**: Build the public HTTPS webhook receiver that validates Google Pub/Sub push messages, deduplicates notifications, and triggers real-time delta sync with a fast acknowledgment (design target $<200\text{ ms}$ in-region; see the measured-latency note below).
- **Files Involved**:
  - `server/src/routes/webhook.routes.js`
  - `server/src/controllers/webhook.controller.js`
  - `server/src/services/pubsub.service.js`
  - `scripts/tests/phase3/test-3.7-pubsub.js`
- **Key Deliverables**:
  - `POST /api/webhooks/gmail/pubsub`: receives Google push body, decodes base64 `message.data` (`{ emailAddress, historyId }`).
  - Pub/Sub authentication: validates query/header secret token to reject forged webhooks.
  - Notification deduplication: `SHA256(messageId + historyId)` cached in Redis with a 10-minute TTL. Duplicate pushes immediately return `HTTP 200` without re-enqueuing.
  - Fast acknowledgment: returns `HTTP 202 Accepted` after one Redis dedup write, one indexed account lookup and one enqueue into `syncQueue` (priority 1). **Measured:** ~480 ms from a remote dev machine to Upstash/Neon over TLS (round-trip dominated); the suite asserts under 1200 ms server-side. The sub-200 ms figure is a same-region deployment target, not a verified result.
  - Fail-closed authentication: with no `PUBSUB_VERIFICATION_TOKEN` configured the endpoint rejects every push (HTTP 401). The dedup reservation is released if handling fails after reservation, so Google's retry of a 5xx is processed rather than swallowed as a duplicate. Pushes missing `messageId` dedupe on a hash of their payload.
- **Verification**: Run `node scripts/run-tests.js --test=3.7` validating base64 decoding, token verification, bounded ACK latency, and duplicate push suppression.

---

### Subphase 3.8: Watch Lease Maintenance, Confirmed Unsubscribe Assistant & Full Phase 3 Regression Suite
- **Objective**: Automate proactive 5-day Gmail watch renewals, implement the RFC 2369 Confirmed Unsubscribe Assistant, and validate the full system with chaos/adversarial tests.
- **Files Involved**:
  - `server/src/workers/maintenance.worker.js`
  - `server/src/workers/unsubscribe.worker.js`
  - `server/src/services/unsubscribe.service.js`
  - `client/src/components/inbox/UnsubscribeModal.jsx`
  - `scripts/tests/phase3/test-3.8-maintenance-suite.js`
- **Key Deliverables**:
  - Repeatable BullMQ maintenance job (Job Scheduler, 03:00 UTC, idempotent upsert) plus an immediate scan on every boot (free-tier hosts sleep and can miss the cron) and a watch registration enqueued at OAuth connect: checks `EmailAccount.watchExpiration` and calls `users.watch()` for accounts expiring in $\le 2$ days. Renewal writes **only** `watchExpiration`; the `historyId` returned by `users.watch` is NEVER stored in `EmailAccount.historyId`, which is the delta-sync cursor (overwriting it would permanently skip unsynced mail).
  - `UnsubscribeRequest` database model tracking `{ emailId, mechanism: 'MAILTO'|'HEADER_LINK', status: 'PENDING'|'CONFIRMED'|'EXECUTED' }`.
  - Confirmed Unsubscribe Assistant: detects valid `List-Unsubscribe` headers, presents an accessible confirmation modal in the UI, and dispatches the unsubscription worker. Header values are untrusted: only `https://` targets that pass the SSRF policy (`utils/safeHttp.js`: https/443 only, no credentials, no private/loopback/link-local IPs, re-checked at DNS-connect time, every redirect re-validated) are ever fetched; mailto recipients must be a single valid address and subject/body are CR/LF-stripped (RFC 2047/base64 encoded) so header injection is impossible. The requested mechanism must be one the live header offers; a request is only `EXECUTED` after a real delivery succeeds, confirms are idempotent per email, and every state change commits with its `AuditLog`.
  - Full Phase 3 Adversarial Test Suite:
    1. Simultaneous duplicate Pub/Sub pushes produce exactly 1 sync.
    2. Simulated worker crash mid-batch preserves transactional state.
    3. Simulated Redis outage degrades gracefully to Postgres reads without crashing.
    4. Safety Engine `DENY` is never retried by queue workers.
- **Verification**: Run `node scripts/run-tests.js --phase=3` verifying all 9 Phase 3 suites (3.1-3.8 plus the 3.9 hardening suite) pass with 100% clean assertions.

### Subphase 3.9: Production Hardening (post-review remediation)
- **Objective**: Close defects found by the 3.5-3.8 audit, each proven against real infrastructure rather than helper functions.
- **Files Involved**: `server/src/utils/safeHttp.js`, `server/src/middlewares/admin.middleware.js`, `server/src/workers/index.js`, `server/src/utils/retryStrategy.js`, `scripts/tests/phase3/test-3.9-hardening.js`.
- **Verification**: `node scripts/run-tests.js --test=3.9`: real BullMQ workers prove DENY runs exactly once, transient errors retry with jitter, exhaustion dead-letters; SSRF/CRLF adversarial inputs; admin authorization; crash redelivery; concurrent-execution CAS; boot wiring; end-to-end unsubscribe and maintenance jobs through real queues.

---

## 5. Phase 3 Verification & Acceptance Checklist

- [x] **3.1**: Redis infrastructure establishes resilient reconnection and circuit breaker degrades to HTTP 503 during outages.
- [x] **3.2**: BullMQ multi-queue scaffold instantiates 5 queues with worker lifecycle management and graceful shutdown.
- [x] **3.3**: Async delta sync offloads from HTTP thread to BullMQ with per-account concurrency locks and fast HTTP 202 ACK.
- [x] **3.4**: Async Tier-2 AI classification processes `UNCATEGORIZED` messages with rate-limited worker pools and fail-closed persistence.
- [x] **3.5**: Actions queue executes approved Gmail mutations off the request thread with cryptographic idempotency keys.
- [x] **3.6**: Reliability engine enforces bounded exponential backoff with jitter and moves exhausted jobs to Dead-Letter Queues.
- [x] **3.7**: Google Cloud Pub/Sub push webhook decodes base64 notifications, deduplicates events, and ACKs fast (design target $<200\text{ ms}$ in-region; measured ~480 ms cross-internet, asserted under 1200 ms).
- [x] **3.8**: Maintenance worker renews 7-day watch leases (without touching the sync cursor), Confirmed Unsubscribe assistant processes RFC 2369 headers behind an SSRF/CRLF-safe delivery path, and the adversarial suite passes 100%.
- [x] **3.9**: Production hardening suite proves real-queue retry/DLQ semantics, admin authorization, crash recovery, and wiring of all five workers.


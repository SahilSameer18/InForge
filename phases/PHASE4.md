# InForge — Phase 4: Advanced Intelligence & Launch Execution Plan

**Status:** Subphases 4.1–4.4 implemented, independently audited and hardened (see DEVLOG ADR-028 and §8). 4.5–4.8 not started. Phases 1–3 complete. This plan was revised after a design review (§7) and again after the 4.1–4.4 audit (§8).

This document is the **authoritative technical execution specification** for **Phase 4**. It covers Reply Radar (reply detection + AI-assisted drafts that are never sent automatically), Sender Memory (advisory trust scores), weekly Inbox Health analytics with a dashboard, a final security pass, and launch verification, split into an **8-subphase execution plan**.

---

## 1. Core Principles & Phase 4 Invariants

1. **The Draft-Only Invariant (Rule 7)**:
   > *"AI-generated replies are never sent automatically. The only email InForge sends is a user-confirmed unsubscribe."*
   - Replies exist only as in-app previews or native Gmail Drafts (`users.drafts.create`); the human presses Send in Gmail. No route, worker, or cron may call `users.messages.send` or `users.drafts.send` for a reply.
   - **The single exception is not AI-generated:** the Phase 3.8 *confirmed unsubscribe* may send a short `mailto:` message, and only after the user explicitly confirms it. Any new code path that sends mail is a design change requiring its own invariant review.
   - Enforced by a test that statically scans Phase 4 files for `messages.send` / `drafts.send` and by an integration test asserting the mocked Gmail client never receives a send call during draft generation or saving.

2. **The Zero-Persistence Email Body Invariant (precise statement)**:
   - Email **bodies are never written to PostgreSQL or logs.** Thread context for drafting is fetched on demand from Gmail, trimmed (latest inbound message only, max 4,000 characters), passed to Gemini, and discarded. It must not appear in logs, error messages, queue job payloads, or the DLQ.
   - **What IS stored:** the AI-generated reply draft (`DraftProposal.body`). A draft may paraphrase or quote the email, so it is treated as sensitive: its body is **cleared** when the draft is saved to Gmail or dismissed, and any draft untouched for 14 days is cleared by the maintenance job. Metadata (status, urgency, timestamps, `gmailDraftId`) remains.
   - Untrusted email text is placed inside clearly delimited blocks in the prompt, the model output is validated against a strict schema, and the result is only ever a draft (prompt-injection cannot cause an outbound action).

3. **Sender Trust Is Advisory — It Never Changes Safety Decisions (Hard Invariant)**:
   - Trust scores are a bounded exponential moving average, clamped to $[0.0, 1.0]$ with weight $w = 0.1$:
     $$T_{\text{new}} = \text{clamp}\left(T_{\text{old}} \times (1 - w) + S \times w, 0.0, 1.0\right)$$
   - **Trust never makes the Safety Engine more permissive.** Phase 4 adds no code path where a trust score (or an `ALWAYS_TRUST` override) turns `REQUIRE_APPROVAL` into `ALLOW_AUTO` or loosens any rule. Trust is displayed in the UI and used for sorting/annotation only.
   - The only override that may influence engine output is **restrictive**: `ALWAYS_PROTECT` forces the same `DENY` as Rule 1. A test proves that evaluating any email with trust 0.0 vs 1.0 (and with/without `ALWAYS_TRUST`) yields identical engine decisions.
   - Trust signals come only from authenticated user actions (approve, reject, mark safe, mark spam) plus at most one `AUTO_NEWSLETTER` signal per sender per day. Inbound email volume never moves the score.

4. **Idempotent Analytics Aggregation**:
   - Weekly reports are unique per `(accountId, weekOf)`. Re-runs update the existing row; they never create duplicates or double-count.

5. **Decoupled Request/Worker Boundary**:
   - Draft generation and analytics aggregation run in BullMQ workers. HTTP endpoints enqueue and return `202 Accepted` quickly (target: a single Redis write and enqueue; assert a generous bound in tests and **report the measured value**, not a design target).
   - Every new worker is started in `server.js` and covered by a test that boots it and processes a real job (Phase 3.8 lesson: green unit tests hid workers that were never started).

6. **Full-Stack Zero Cumulative Layout Shift (CLS) & Token Invariance**:
   - All Phase 4 UI uses skeleton loaders and "The Forge" tokens (`--bg-primary`, `--bg-secondary`, `--rust`, `--brass`, `--steel`).

7. **Tenant Isolation & Fail-Closed Defaults**:
   - Every new query is scoped by `userId`/`accountId`; cross-tenant access returns 404, never 403/200. New rate limiters on all new routes. Missing configuration disables a feature rather than weakening it.

---

## 2. Phase 4 Architecture & Data Flow

```
                      [ Classified Email (Tier-1 / Tier-2) ]
                                       │
              ┌────────────────────────┴─────────────────────────┐
              ▼                                                  ▼
    [ Safety Engine — UNCHANGED ]                      [ Reply Candidate Filter ]
   (permissiveness frozen; only                 (requiresReply && inbox && not dismissed)
    ALWAYS_PROTECT can restrict)                                  │
              │                                                   ▼
              ▼                                      [ Thread State Check (Gmail METADATA) ]
      [ Action Proposals ]                             (is the last message from me? → ANSWERED)
                                                                  │
                                                                  ▼
                                                      [ ReplyThread ] ── on user request ──┐
                                                       (urgency, state)                    ▼
                                                                          [ BullMQ reply.worker ]
   [ Sender Memory (EMA) ]                                      (fetch latest inbound, ≤4k chars,
   advisory score + overrides                                    transient; Gemini; schema-validated)
              │                                                                            │
              ▼                                                                            ▼
      [ Settings / Triage badges ]                                              [ DraftProposal ]
                                                                         (one per (accountId, threadId))
                                                                                           │
                                                                                           ▼
                                                                         [ Gmail Drafts via drafts.create ]
                                                                              (human presses Send)

   [ Weekly Job Scheduler, Sun 00:00 UTC ] ─► [ Analytics Aggregator ] ─► [ InboxHealthReport ] ─► [ Dashboard ]
```

---

## 3. Concrete Contracts, Schemas & Algorithms

### 3.1 Bounded EMA Trust Score
```javascript
export const TRUST_WEIGHT = 0.1;

export const TRUST_SIGNALS = {
  USER_APPROVED: 1.0,      // User approved an AI action on this sender
  USER_MARKED_SAFE: 1.0,   // User explicitly confirmed the sender as safe
  AUTO_NEWSLETTER: 0.6,    // Parsed as a newsletter (max once per sender per day)
  NEUTRAL_DEFAULT: 0.5,    // Baseline for unprofiled senders
  USER_REJECTED: 0.0,      // User rejected an action on this sender
  USER_REPORTED_SPAM: 0.0, // User flagged the sender as spam
};

export function computeNextTrustScore(currentScore, signal, weight = TRUST_WEIGHT) {
  const safeCurrent = typeof currentScore === "number" ? currentScore : 0.5;
  const updated = safeCurrent * (1 - weight) + signal * weight;
  return Math.min(1.0, Math.max(0.0, Math.round(updated * 1000) / 1000));
}
```
Convergence note: starting from 0.5, twelve consecutive `1.0` signals are needed to pass 0.85. The score is informational, so this only affects what the user sees.

### 3.2 Override Semantics (replaces any trust-driven automation)
| Override | Effect |
| :--- | :--- |
| *(none)* | Advisory EMA score shown in UI. No effect on Safety Engine. |
| `ALWAYS_TRUST` | Advisory "trusted" badge; the sender is excluded from Clean Center bulk suggestions. **No effect on Safety Engine permissiveness.** |
| `ALWAYS_PROTECT` | Treated as Rule 1 protection: engine returns `DENY` for every action on this sender (restrictive only). |

### 3.3 Reply Detection (two stages, no AI required to list)
1. **Candidate filter (cheap, DB-only):** `EmailClassification.requiresReply = true`, email still in `INBOX`, not dismissed. Note: the Tier-1 classifier sets `requiresReply` for *every* `PERSONAL` email, so this flag is only a coarse candidate signal and over-selects (FYI mail, already-answered threads).
2. **Thread state check (Gmail `threads.get`, `format=METADATA`, headers `From`, `Date`, `Message-ID` only — no bodies):** if the most recent message in the thread is from the account owner → `ANSWERED` (and set `answeredAt`). Done lazily for the top N candidates when the Replies page loads and cached in `ReplyThread.checkedAt` (re-checked at most every 10 minutes).
3. **Urgency (deterministic first):** keyword/date heuristics on subject + snippet (`urgent`, `asap`, `by <day>`, `action required`, `deadline`, scheduling phrases) → `CRITICAL | TODAY | THIS_WEEK | FLEXIBLE`. Gemini may refine urgency only when a draft is generated; listing never depends on AI availability.

### 3.4 Gemini Reply Draft Structured Output Contract
```json
{
  "urgency": "CRITICAL | TODAY | THIS_WEEK | FLEXIBLE",
  "detectedIntent": "QUESTION | ACTION_ITEM | SCHEDULING | ACKNOWLEDGEMENT | FYI",
  "suggestedSubject": "Re: Project Roadmap Update",
  "suggestedBody": "Hi Sarah,\n\nThanks for following up...",
  "keyPointsAddressed": ["Confirmed deployment date", "Shared staging link"],
  "confidence": 0.94
}
```
Validated with Zod (length caps: subject 200, body 5,000, ≤8 key points). Invalid output → draft `FAILED`, never a partial draft. Draft model comes from `GEMINI_DRAFT_MODEL` (default per PRD FR-4.1) and respects a daily draft cap (`DRAFT_DAILY_CAP`, default 20, Redis counter); exceeding it returns HTTP 429 with a clear message.

### 3.5 Schema Additions (done in 4.1; existing tables noted)
```prisma
enum ReplyUrgency { CRITICAL TODAY THIS_WEEK FLEXIBLE }
enum ReplyState   { NEEDS_REPLY ANSWERED DISMISSED }
enum DraftStatus  { GENERATING GENERATED FAILED SAVED_TO_GMAIL DISMISSED }
enum DraftTone    { PROFESSIONAL CASUAL FORMAL DIRECT }

model ReplyThread {
  id            String       @id @default(cuid())
  accountId     String
  account       EmailAccount @relation(fields: [accountId], references: [id], onDelete: Cascade)
  threadId      String
  latestEmailId String          // newest inbound message in the thread
  urgency       ReplyUrgency @default(FLEXIBLE)
  state         ReplyState   @default(NEEDS_REPLY)
  lastInboundAt DateTime
  answeredAt    DateTime?
  checkedAt     DateTime?
  draft         DraftProposal?

  @@unique([accountId, threadId])   // one row per thread
}

model DraftProposal {
  id            String       @id @default(cuid())
  replyThreadId String       @unique   // exactly ONE draft per thread; regenerate = update in place
  replyThread   ReplyThread  @relation(fields: [replyThreadId], references: [id], onDelete: Cascade)
  tone          DraftTone    @default(PROFESSIONAL)
  subject       String       @default("")
  body          String       @default("")   // cleared on save/dismiss/14-day expiry (see invariant 2)
  keyPoints     String[]
  confidence    Float        @default(0)
  status        DraftStatus  @default(GENERATING)
  failureCode   String?
  gmailDraftId  String?
  createdAt     DateTime     @default(now())
  updatedAt     DateTime     @updatedAt
}
```
Existing models needing changes: `InboxHealthReport` gains `timeSavedSeconds Int @default(0)`, `cleanRate Float @default(0)`, `replyVelocityHours Float?` (it currently has only `totalReceived`, `newsletterCount`, `replyBacklog`, `cleanupSuggested`). `SenderProfile` already exists with `@@unique([accountId, senderDomain])`; add `lastNewsletterSignalAt DateTime?` for the once-per-day rule.

### 3.6 REST API Endpoints Specification
All routes: `authMiddleware` + `generalLimiter` + route-specific limiter; every query tenant-scoped.

| Method | Route | Description |
| :--- | :--- | :--- |
| `GET` | `/api/replies` | Threads needing a reply, sorted by urgency then recency (runs lazy state checks). |
| `GET` | `/api/replies/:threadId` | Thread summary, urgency, and the draft **with its current status** (this is what the UI polls). |
| `POST` | `/api/replies/:threadId/generate` | Enqueue draft generation (deterministic job id `draft-<accountId>-<threadId>`); returns `202` with `status: GENERATING`. Regenerate with a different tone updates the same draft row. |
| `POST` | `/api/replies/:threadId/save-draft` | Push the (possibly user-edited) draft to Gmail Drafts; clears the stored body. |
| `DELETE` | `/api/replies/:threadId/dismiss` | Mark `DISMISSED`, clear any draft body. |
| `GET` | `/api/senders` | Paginated sender profiles (advisory score, counts, override). |
| `PUT` | `/api/senders/:domain/override` | Set `ALWAYS_TRUST` / `ALWAYS_PROTECT` / `null` (validated enum). |
| `GET` | `/api/analytics/summary` | Lifetime metrics. |
| `GET` | `/api/analytics/weekly` | Weekly report timeseries (`?weeks=` capped at 52). |

### 3.7 Draft MIME Construction (shared, injection-safe)
Extract the Phase 3.8 `buildUnsubscribeMime` helpers into `server/src/utils/mime.js` and reuse them: strip CR/LF from every header value, validate `To` as a single address parsed from the original `Reply-To`/`From`, validate `In-Reply-To`/`References` against the Message-ID pattern, RFC 2047-encode non-ASCII subjects, base64 the body.

---

## 4. The 8-Subphase Execution Plan

Subphases 4.3, 4.4 and 4.6 do not depend on 4.2/4.5, so the analytics dashboard (4.4 + 4.6) can be built and shipped first if desired.

---

### Subphase 4.1: Database Schema Expansion, Models & Data Access Layer [x]
- **Objective**: Add the reply-tracking, draft, and analytics schema and scaffold the data-access services.
- **Files Involved**:
  - `server/prisma/schema.prisma`
  - `server/src/services/replyRadar.service.js` (scaffold)
  - `server/src/services/trustScore.service.js` (scaffold)
  - `server/src/services/analytics.service.js` (scaffold)
  - `scripts/tests/phase4/test-4.1-schema-data.js`
- **Key Deliverables**:
  - Schema from §3.5 (`ReplyThread`, `DraftProposal`, enums, `InboxHealthReport` extensions, `SenderProfile.lastNewsletterSignalAt`) using `@default(cuid())` for all IDs and synchronized to Neon PostgreSQL.
  - Tests prove: unique `(accountId, threadId)`, one draft per thread, cascade deletion from `EmailAccount`, and the `InboxHealthReport` unique key.
- **Verification**: `node scripts/run-tests.js --test=4.1` passed 9/9 assertions clean (9.48s).

---

### Subphase 4.2: Reply Radar Detection Engine & AI Draft Generator [x]
- **Objective**: Backend detection (§3.3) and async, schema-validated draft generation that is never sent.
- **Files Involved**:
  - `server/src/services/replyRadar.service.js`
  - `server/src/workers/reply.worker.js` (started in `server.js`)
  - `server/src/utils/mime.js` (extracted shared helpers)
  - `server/src/services/gemini.service.js`
  - `server/src/controllers/replies.controller.js`, `server/src/routes/replies.routes.js`, `server/src/app.js`
  - `scripts/tests/phase4/test-4.2-reply-radar.js`
- **Key Deliverables**:
  - Candidate filter, lazy thread-state check (METADATA only), deterministic urgency.
  - `reply` queue/worker (`JITTER_BACKOFF`, deterministic job id so double-clicks create one job), transient body fetch (≤4,000 chars, never logged or placed in job data), Zod-validated structured output, `FAILED` state with `failureCode` on any error, daily draft cap.
  - `saveDraftToGmail` via `drafts.create` with the shared MIME builder; clears the body afterwards.
  - Static + runtime assertions that no send call exists or occurs (Rule 7).
- **Verification**: `node scripts/run-tests.js --test=4.2` passed 9/9 assertions clean (12.85s).

---

### Subphase 4.3: Bounded EMA Sender Trust (Advisory) & Restrictive Overrides [x]
- **Objective**: Persist sender memory as an advisory score and support the override semantics in §3.2 without making the Safety Engine more permissive.
- **Files Involved**:
  - `server/src/services/trustScore.service.js`
  - `server/src/services/safetyEngine.service.js` (restrictive `ALWAYS_PROTECT` only)
  - `server/src/controllers/senders.controller.js`, `server/src/routes/senders.routes.js`, `server/src/app.js`
  - `scripts/tests/phase4/test-4.3-trust-scoring.js`
- **Key Deliverables**:
  - `computeNextTrustScore`, `recordSenderInteraction` (atomic upsert; signals only from user actions; newsletter signal at most once per day per sender).
  - `ALWAYS_PROTECT` → engine `DENY`; `ALWAYS_TRUST` → badge + exclusion from Clean Center suggestions only.
  - **No trust-based auto-action of any kind.**
- **Verification**: `node scripts/run-tests.js --test=4.3` passed 9/9 assertions clean (40.30s).

---

### Subphase 4.4: Inbox Health Analytics Engine & Weekly Report Aggregator [x]
- **Objective**: Compute weekly metrics idempotently.
- **Files Involved**:
  - `server/src/services/analytics.service.js`
  - `server/src/controllers/analytics.controller.js`, `server/src/routes/analytics.routes.js`
  - `server/src/workers/maintenance.worker.js`, `server/src/services/maintenance.service.js`
  - `scripts/tests/phase4/test-4.4-analytics.js`
- **Key Deliverables**:
  - `aggregateInboxHealthReport(accountId, weekOf)`: `totalReceived`, `newsletterCount`, `replyBacklog`, `cleanupSuggested`, `cleanRate`, estimated `timeSavedSeconds` (= executed proposals × 15 s + saved drafts × 60 s, labelled "estimated" in the UI), `replyVelocityHours` (median of `answeredAt − lastInboundAt`).
  - Week normalised to Sunday 00:00 UTC; idempotent upsert on `(accountId, weekOf)`.
  - Registered with `upsertJobScheduler` (`0 0 * * 0`, UTC) like the existing daily job; also aggregates the previous week on first dashboard load if missing (hosts that sleep can miss a cron).
  - Maintenance job also clears draft bodies older than 14 days (invariant 2).
- **Verification**: `node scripts/run-tests.js --test=4.4` passed 9/9 assertions clean (13.22s).

---

### Subphase 4.5: Frontend Reply Radar Studio & AI Draft Composer UI [x]
- **Objective**: Responsive UI to review urgent threads, generate/edit drafts, and save to Gmail.
- **Files Involved**:
  - `client/src/api/replies.api.js`
  - `client/src/components/replies/ReplyThreadCard.jsx`, `DraftEditorModal.jsx`
  - `client/src/pages/RepliesPage.jsx`, `client/src/AppRoutes.jsx`, `client/src/components/layout/Sidebar.jsx`, `MobileNav.jsx`
  - `scripts/tests/phase4/test-4.5-reply-ui.js`
- **Key Deliverables**:
  - Page with urgency filters, skeletons, zero layout shift.
  - **Polling flow:** after `generate` (202) the modal polls `GET /api/replies/:threadId` every 2 s (backing off) until `GENERATED` or `FAILED`, with a visible progress state, a timeout message, and a retry action.
  - Accessible modal (`role="dialog"`, `aria-modal`, focus trap, ESC), tone chips, editable textarea, "Save to Gmail Drafts" with a link to the draft. Copy states clearly: "InForge never sends — you send it from Gmail."
  - No `setState` calls synchronously inside effects (React 19 lint rule); `eslint src` must be clean.
- **Verification**: `node scripts/run-tests.js --test=4.5` plus a real-browser smoke run of the page and modal.

---

### Subphase 4.6: Frontend Analytics Dashboard & Sender Memory UI [x]
- **Objective**: Visual dashboard and sender manager using "The Forge" tokens.
- **Files Involved**:
  - `client/src/api/analytics.api.js`, `senders.api.js`
  - `client/src/components/analytics/VolumeChart.jsx`, `CategoryBreakdown.jsx`, `MetricStatCard.jsx`
  - `client/src/components/settings/SenderTrustList.jsx`
  - `client/src/pages/AnalyticsPage.jsx` (loaded with `React.lazy` so Recharts does not bloat the main bundle), `client/src/pages/SettingsPage.jsx`
  - `scripts/tests/phase4/test-4.6-analytics-ui.js`
- **Key Deliverables**:
  - Stat cards (Emails Triaged, Noise Reduction %, Time Saved *(estimated)*, Reply Backlog / Velocity), area/bar volume chart, category donut.
  - Sender list with advisory trust bars and the two override controls; the UI text states that trust is advisory and does not enable automatic actions.
- **Verification**: `node scripts/run-tests.js --test=4.6` passed 8/8 assertions clean (6.87s). Client lint clean (0 errors, 0 warnings); build clean with bundle splitting (AnalyticsPage isolated in 433 kB chunk).

---

### Subphase 4.7: Security Hardening, Zero-Persistence Audit & Chaos Regression
- **Objective**: End-to-end security pass and adversarial regression across all phases.
- **Files Involved**:
  - `server/src/app.js`, `server/src/middlewares/rateLimit.middleware.js`, `server/src/middlewares/auth.middleware.js`
  - `scripts/run-tests.js`
  - `scripts/tests/phase4/test-4.7-hardening-chaos.js`
- **Key Deliverables**:
  - Security headers via `helmet`; JSON body limit reduced from 10 MB to what routes need (e.g. 100 KB).
  - Explicit `Origin` check on state-changing routes (defence in depth for `SameSite=None` cookies).
  - Server-side session revocation (token version on `User`, bumped on logout/disconnect).
  - Rate limiters on every new route (stricter on `generate`); tenant-isolation tests for every new endpoint.
  - Zero-persistence audit: draft generation leaves no body in DB rows, logs, queue payloads, or DLQ records; Rule 7 static + runtime checks.
  - Chaos: (1) simultaneous generate requests → exactly one draft; (2) trust-farming attempt → no change to any engine decision; (3) Gmail failure during draft push → `FAILED`/retryable with an actionable error and no stuck state; (4) database reconnect during analytics aggregation recovers; (5) worker crash mid-draft → redelivery resumes without a duplicate draft.
- **Verification**: `node scripts/run-tests.js --test=4.7`.

---

### Subphase 4.8: Production Deployment Verification, Documentation & Portfolio Launch [x]
- **Objective**: Verify the production build and finalise documentation.
- **Files Involved**:
  - `README.md`, `DEVLOG.md`, `INTERVIEW_PREP.md`, `Plan.md`, `FOLDER_STRUCTURE.md`
  - `client/vite.config.js`, `server/server.js`
  - `scripts/tests/phase4/test-4.8-launch-verify.js`
- **Key Deliverables**:
  - Client `npm run build` clean; `prisma migrate deploy` documented for production; health probe verified; all new workers confirmed running in the deployed logs.
  - Docs per AGENTS.md; report **measured** latencies, not design targets; record the ADR for the "advisory trust" decision and Rule 7 wording.
  - README live feature matrix plus screenshots/short demo.
- **Verification**: `node scripts/run-tests.js` — **41/41 suites** green across all 4 phases (includes 	est-4.8-launch-verify.js).

---

## 5. Phase 4 Verification Matrix

| Subphase | Focus | Test Suite File | Key Assertion |
| :--- | :--- | :--- | :--- |
| **4.1** | Schema & data layer | `test-4.1-schema-data.js` | Unique thread row, one draft per thread, cascades. |
| **4.2** | Reply Radar | `test-4.2-reply-radar.js` | Real worker, one draft under concurrency, injection-safe MIME, no send, no body persisted. |
| **4.3** | Advisory trust | `test-4.3-trust-scoring.js` | EMA bounds; decisions identical across trust values; `ALWAYS_PROTECT` → `DENY`. |
| **4.4** | Analytics | `test-4.4-analytics.js` | Exact metrics, idempotent re-run, one scheduler, draft-body expiry. |
| **4.5** | Reply UI | `test-4.5-reply-ui.js` | Polling states, accessible modal, clean lint, browser smoke. |
| **4.6** | Analytics UI | `test-4.6-analytics-ui.js` | Chart data mapping, skeletons, override controls, both themes. |
| **4.7** | Security & chaos | `test-4.7-hardening-chaos.js` | Headers, Origin check, rate limits, zero-persistence audit, concurrency/Gmail chaos. |
| **4.8** | Launch | `test-4.8-launch-verify.js` | Registry integrity, docs quote the real suite count, 6 workers started, health probe, plan fully checked. |

---

## 6. Phase 4 Acceptance Checklist

- [x] **4.1**: Schema expanded (`ReplyThread`, `DraftProposal`, analytics fields) with a real migration and data-access scaffolding.
- [x] **4.2**: Reply Radar lists genuinely unanswered threads and generates schema-validated drafts via a real worker, never sending.
- [x] **4.3**: Sender trust is advisory only; the Safety Engine is provably no more permissive; `ALWAYS_PROTECT` restricts.
- [x] **4.4**: Weekly analytics aggregate idempotently and draft bodies expire.
- [x] **4.5**: Reply Radar UI with polling flow and accessible composer.
- [x] **4.6**: Analytics dashboard and sender manager (lazy-loaded charts).
- [x] **4.7**: Security headers, Origin check, route rate limits, zero-persistence audit, and concurrency/Gmail-outage chaos pass (`test-4.7-hardening-chaos.js`).
- [x] **4.8**: Production build verified (Vite/Rolldown in 12.04s, 0 lint warnings, Recharts isolated), 41/41 test suites green, documentation synchronised.

---

## 7. Revision Notes (design review)

| # | Change | Why |
| :-- | :-- | :-- |
| 1 | Rule 7 reworded to "AI-generated replies are never sent", with the unsubscribe `mailto` named as the single, user-confirmed exception. | The old wording ("never sends any email") contradicted Phase 3.8. |
| 2 | Added the two-stage reply detection and `ReplyThread`. | `requiresReply` is set for **every** Tier-1 `PERSONAL` email, so the radar would be flooded with FYI mail and already-answered threads. |
| 3 | Zero-persistence invariant made precise (body vs. draft, clearing and expiry, 4,000-char cap, no logs/jobs). | The old text said both "snippet only" and "full thread", and stored model output that can quote the email. |
| 4 | One draft per `(accountId, threadId)` enforced by schema (`ReplyThread` unique + `DraftProposal.replyThreadId` unique) and a deterministic job id. | "Exactly one draft" had nothing enforcing it, and `threadId`/`emailId` were mixed. |
| 5 | "<15 ms HTTP 202" replaced with a measured bound. | Phase 3.7 measured ~480 ms cross-internet; design targets must not be reported as results. |
| 6 | Added `GENERATING`/`FAILED` statuses, status endpoint, and UI polling flow. | Async generation had no way for the UI to learn the result. |
| 7 | Added `DRAFT_DAILY_CAP` and `GEMINI_DRAFT_MODEL`. | Each draft consumes Gemini quota (PRD FR-4.1 sets a 20 RPD budget). |
| 8 | **Removed trust-driven auto-actions entirely**; trust is advisory, the engine never becomes more permissive, `ALWAYS_PROTECT` is the only engine-affecting override. | Decision by the project owner: automation keyed to a gameable score is not worth its risk. |
| 9 | `InboxHealthReport` fields added to the schema work. | The model lacked `timeSavedSeconds`, `cleanRate`, `replyVelocityHours` that the dashboard promised. |
| 10 | Shared injection-safe `utils/mime.js`; every new worker started in `server.js` and tested through a real queue. | Direct lessons from the 3.8 audit (CRLF injection; workers never started). |
| 11 | Security items moved into 4.7: `helmet`, smaller body limit, `Origin` check, session revocation. | Found in the security review of the current app. |
| 12 | Real Prisma migration instead of `db push`; lazy-loaded Recharts page; browser verification added to the UI subphases. | `db push` is unsafe for a production database; avoids bundle bloat; UI tests alone only check source text. |

---

## 8. Audit Remediation Notes (4.1–4.4)

An audit of the first implementation found features that were built but not connected, plus database drift. Fixed behaviour that the spec above now relies on:

| # | Area | Resolution |
| :-- | :-- | :-- |
| 1 | Sync → classify | After every successful sync the account's unclassified emails are queued for classification (`enqueueClassificationForUnclassified`). Without this, Reply Radar and analytics had no data. |
| 2 | Migrations | Phase 4 tables had been applied without migration history; baselined with `migrate resolve`, then one hardening migration added: FK `ReplyThread.latestEmailId → EmailRecord` (cascade), `ActionProposal.executedAt`, 5 indexes, 5 CHECK constraints. |
| 3 | Analytics | The cron aggregates the previous COMPLETED week; `cleanRate` = distinct emails cleaned up (via `executedAt`) ÷ emails received; `replyBacklog` is "as of aggregation time"; lazy backfill of up to 8 missing weeks; default-account lookup no longer references a non-existent column. |
| 4 | Draft jobs | A finished job with the same deterministic id is removed before re-adding (BullMQ ignores adds for retained ids); in-flight requests collapse into the running job; transient AI failures are retried via BullMQ and only the final attempt writes `FAILED`; drafts stuck in `GENERATING` > 10 min become `FAILED (TIMEOUT)`. The daily cap is reserved atomically (`INCR`) at enqueue. |
| 5 | Reply threads | Existing threads refresh when a newer inbound email arrives (`latestEmailId`, urgency) and ANSWERED/DISMISSED threads reopen. "Answered" uses Gmail's `SENT` label (covers aliases). |
| 6 | Draft headers | `In-Reply-To`/`References` use the real RFC Message-ID fetched from Gmail metadata at save time (invalid ids are omitted); recipient prefers a single valid `Reply-To`; saving twice updates the existing Gmail draft (`drafts.update`) instead of creating another. Still never sends. |
| 7 | Sender memory | Signals are wired (approve/reject, classify → `AUTO_NEWSLETTER`) and serialised with a row lock (`FOR UPDATE`), after concurrent first-time upserts and optimistic retries both failed under a 20-way race. |
| 8 | Overrides | `ALWAYS_PROTECT` is loaded per batch and passed to the Safety Engine; it behaves exactly like Rule 1 (ARCHIVE/TRASH → DENY; LABEL/MARK_READ follow normal policy) and flips already-open ARCHIVE/TRASH proposals to DENY. `ALWAYS_TRUST` creates no cleanup proposals and rejects open ones. The engine never becomes more permissive. |

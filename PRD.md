# Product Requirements Document (PRD)

**Project Name:** InForge  
**Document Version:** 1.0.0  
**Status:** Approved for Architecture & Implementation  
**Target Delivery:** Phased Rollout (Parts 0–4)  
**Author:** Sahil Sameer Siddique  

---

## 1. Executive Summary & Vision

### 1.1 Problem Statement
Modern professionals and power users receive hundreds of emails daily, 70% of which are non-urgent newsletters, promotional blasts, and automated receipts. While generative AI models promise "automated inbox triage," users and enterprises overwhelmingly reject autonomous AI email tools because **LLMs hallucinate, misclassify edge cases, and cannot be trusted with write/delete access to real mailboxes**. A single misclassified banking alert or accidentally trashed contract causes catastrophic data loss.

### 1.2 Product Vision
**InForge** is an event-driven, production-grade Gmail safety and automation platform that brings clarity and automated triage to inboxes while enforcing an unshakeable architectural invariant:

> **Core Invariant:**  
> *"The AI may recommend, but a deterministic Safety Engine decides what is allowed to touch the user's real mailbox. The AI never mutates Gmail directly."*

Every action is governed by strict, fail-closed policy guardrails, backed by immutable audit logs, and features a 1-click **Undo** mechanism.

---

## 2. Target Personas & Use Cases

### 2.1 Personas
1. **The Executive / Tech Lead:** Inundated with 300+ emails/day, missing critical stakeholder queries buried under newsletters and Jira notifications. Demands zero accidental archiving of high-priority emails.
2. **The Privacy- & Security-Conscious Professional:** Refuses to use black-box AI tools. Demands verifiable guardrails, explicit approvals, and cryptographic token security.
3. **Engineering Recruiters & Hiring Managers:** Evaluating the developer’s architectural caliber across distributed systems, message queues, race condition handling, and AI safety.

### 2.2 Core Use Cases
- **Silent Triage:** Auto-categorize newsletters, receipts, and cold pitches without paying AI inference costs for obvious patterns (Tier-1 deterministic).
- **Safe Cleanup:** Suggest bulk archiving of low-priority emails with a "Dry-Run" preview modal and 1-click Undo.
- **Reply Radar:** Highlight high-priority threads awaiting user response and draft contextual replies saved directly to Gmail drafts (never auto-sent).
- **Sender Trust Memory:** Learn sender credibility over time via bounded exponential moving averages, honoring user overrides.

---

## 3. Product Principles

1. **Fail-Closed by Default:** Any missing signal, low confidence score, or malformed AI output resolves to `REQUIRE_APPROVAL` or `DENY`, never `ALLOW_AUTO`.
2. **Zero Permanent Data Loss:** Permanent email deletion (`messages.delete`) is strictly excluded from V1 scope. Destructive actions are limited to labeling, archiving, and marking as read.
3. **Auditability & Reversibility:** Every mutating action records a `previousState` snapshot before execution, enabling instant 1-click rollback.
4. **Separation of Source of Truth:** PostgreSQL is the authoritative source of truth for accounts, sync states, and history cursors; Redis is strictly an ephemeral queue and caching layer.

---

## 4. Functional Requirements & Feature Roadmap

The platform is structured into **4 independently deliverable phases**:

```mermaid
flowchart LR
    P1["Part 1: Foundation & Delta Sync"] --> P2["Part 2: AI Safety & Approval Engine"]
    P2 --> P3["Part 3: Event-Driven Scaling (Pub/Sub + BullMQ)"]
    P3 --> P4["Part 4: Reply Radar & Trust Scoring"]
```

### Phase 1: Foundation, Auth & Delta Sync Engine
- **FR-1.1 Google OAuth 2.0:** Secure authentication requesting least-privilege scopes (`gmail.readonly` in Phase 1; escalated to `gmail.modify` and `gmail.labels` in Phase 2).
- **FR-1.2 Encrypted Credential Vault:** Access and refresh tokens encrypted at rest using AES-256-GCM. Client-side code never receives raw refresh tokens.
- **FR-1.3 Incremental Sync Engine:** Delta synchronization leveraging Gmail's `historyId` pointer.
- **FR-1.4 Cursor Recovery:** If `historyId` expires (>30 days), system automatically falls back to full pagination without throwing unhandled exceptions.
- **FR-1.5 Tier-1 Deterministic Classifier Engine:**
  - Header inspection: `List-Unsubscribe` $\rightarrow$ `NEWSLETTER`.
  - RegEx parsing: Order/invoice keywords $\rightarrow$ `RECEIPT`.
  - Direct Safety Precedence: Whitelisted financial, security, legal, employment, and government keywords $\rightarrow$ `isProtected = true` and `protectedCategory` saved directly to `EmailRecord`.
- **FR-1.6 Responsive Inbox & Live Body Proxy:**
  - CSS Grid row reflow from 4-column desktop to stacked mobile card with WAI-ARIA 1.2 table semantics.
  - Adaptive detail drawer (slide-over on desktop, bottom-sheet on mobile).
  - Live on-demand body proxying in memory (`GET /api/emails/:id/body`) with zero raw body persistence in PostgreSQL.
- **FR-1.7 Public Marketing Zone & Comparison Matrix:**
  - Decoupled `PublicLayout` with auth-aware `Navbar` ("Dashboard" vs "Log in") and `Footer`.
  - `LandingPage` and `HowItWorksPage` with Fraunces typography.
  - Transparent `ComparisonTable` contrasting InForge's human-in-the-loop safety model against autonomous AI email tools (zero fake testimonials).
  - Single auth entry: Pure Google OAuth on `LoginPage` with no separate `/signup` route.
- **FR-1.8 Resilient UX & Onboarding States:**
  - `FirstSyncProgress` displaying live sync status ticker during initial 250-message mailbox backfill.
  - Persistent sticky `ReconnectBanner` styled with `--rust` token when account is `DISCONNECTED`.
  - Calm, non-alarming error card on `LoginPage` when OAuth consent is denied (`?error=access_denied`).

### Phase 2: AI Intelligence & Deterministic Safety Engine
- **FR-2.1 Tier-2 AI Routing & Quota Optimization:** Only emails left `UNCATEGORIZED` by Tier-1 are forwarded to **Gemini 3.5 Flash Lite** (15 RPM, 500 RPD free tier) with automatic failover to **Gemini 3.1 Flash Lite** (15 RPM, 500 RPD). This unlocks 1,000 daily AI classifications at <200ms latency without hitting the 20 RPD cap of standard models.
- **FR-2.2 Strict Structured Contract:** AI responses validated against a rigid JSON schema (`category`, `priority`, `confidence`, `riskLevel`, `suggestedActions`, `reason`).
- **FR-2.3 Deterministic Safety Engine:**
  - Pure function evaluating `(email, aiResult, policy)`.
  - `isProtected` emails $\rightarrow$ hard `DENY`.
  - High risk level $\rightarrow$ hard `DENY`.
  - Confidence < threshold $\rightarrow$ `REQUIRE_APPROVAL`.
  - Any `"delete"` action $\rightarrow$ hard `DENY`.
- **FR-2.4 Action Proposals & Dry-Run Modal:** Visual review interface displaying suggested actions, reasoning, and impacted messages before execution.
- **FR-2.5 1-Click Undo Engine:** Executes rollbacks using stored `AuditLog.previousState` snapshots.

### Phase 3: Async at Scale — Event-Driven Queues & Real-Time Sync
- **FR-3.1 Real-Time Push Ingestion:** Google Cloud Pub/Sub push webhook delivers Gmail change notifications in real time.
- **FR-3.2 Distributed Queue Architecture (BullMQ + Redis):**
  - `sync`: Delta fetch and normalization.
  - `classify`: Async Tier-2 AI processing off the HTTP thread.
  - `actions`: Executing approved Gmail mutations.
  - `maintenance`: Auto-renewal of 7-day Gmail watch leases every 5 days.
- **FR-3.3 Idempotency & Deduplication:** Cryptographic event fingerprinting prevents duplicate job execution caused by at-least-once Pub/Sub delivery.
- **FR-3.4 Graceful Degradation:** If Redis becomes unreachable, read endpoints continue serving from PostgreSQL; mutation endpoints fail fast with clean HTTP 503s.
- **FR-3.5 Confirmed Unsubscribe Assistant:** Detects valid `List-Unsubscribe` headers (mailto/http), requires explicit user confirmation, and dispatches execution via dedicated BullMQ `unsubscribe` queue with immutable `UnsubscribeRequest` state tracking.

### Phase 4: Advanced Intelligence, Hardening & Launch
- **FR-4.1 Reply Radar:** Detects inbound threads awaiting response, drafts contextual replies via **Gemini 3.5 Flash** (5 RPM, 20 RPD cap dedicated for high-reasoning drafting), and inserts them as **Gmail Drafts** (never auto-sends).
- **FR-4.2 Sender Memory & Trust Scoring:** Bounded Exponential Moving Average ($0.0 \le \text{trust} \le 1.0$) updated per user interaction; is advisory only and never makes the Safety Engine more permissive; manual overrides: `ALWAYS_PROTECT` (restrictive, forces protection) and `ALWAYS_TRUST` (badge and exclusion from cleanup suggestions).
- **FR-4.3 Inbox Health Analytics:** Weekly aggregation report (volume reduction %, newsletter density, backlog clearance rate).
- **FR-4.4 Security Hardening & Rate Limiting:** Sliding-window rate limits across auth, AI, and webhook endpoints; prompt injection defenses treating email bodies as untrusted data.

---

## 5. Non-Functional Requirements (NFRs)

| Domain | Requirement | Target Metric |
| :--- | :--- | :--- |
| **Latency** | UI Inbox Page Load (p95) | $< 350\text{ ms}$ |
| **Throughput** | Pub/Sub Webhook Acknowledgment | $< 200\text{ ms}$ (Enqueues job, returns HTTP 202) |
| **Availability** | Core API Availability | $99.9\%$ (Reads uninterrupted during queue maintenance) |
| **Security** | Token At-Rest Encryption | AES-256-GCM with rotatable master key |
| **Fault Tolerance** | Transient Gmail / AI Failures | Exponential backoff with jitter up to 5 attempts $\rightarrow$ DLQ |
| **Scalability** | Concurrency Control | Max 1 active sync worker per connected account (prevents race conditions) |
| **Responsiveness**| Universal Device Adaptability | 100% fluid reflow from 375px to 1440px+; zero horizontal overflow |
| **Accessibility** | Screen Reader & Keyboard Navigation | WAI-ARIA 1.2 table compliance; 100% accessible focus targets ($\ge$44px) |
| **Visual Stability**| Cumulative Layout Shift (CLS) | $\text{CLS} < 0.05$ via dual-layout matched skeleton loaders |
| **Micro-Interactions**| Animation Performance | 60 FPS GPU transitions strictly $\le 200\text{ ms}$; prefers-reduced-motion support |

---

## 6. Success Metrics & KPIs

1. **Safety Integrity:** 0% accidental mutations executed on protected categories.
2. **Cost Efficiency:** >65% of all incoming emails classified by Tier-1 rules without invoking Gemini API.
3. **Sync Freshness:** New emails indexed in database within $< 10\text{ seconds}$ of receipt via Pub/Sub.
4. **Undo Reliability:** 100% successful state rollback for executed label/archive operations within 24 hours.


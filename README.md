# InForge ⚡

> **Production-grade event-driven Gmail safety and automation platform with deterministic zero-persistence body architecture.**

[![Node.js](https://img.shields.io/badge/Node.js-v20+-339933?style=flat&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-5.x-000000?style=flat&logo=express&logoColor=white)](https://expressjs.com/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat&logo=react&logoColor=black)](https://react.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind-v4-38B2AC?style=flat&logo=tailwind-css&logoColor=white)](https://tailwindcss.com/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Neon_Serverless-4169E1?style=flat&logo=postgresql&logoColor=white)](https://neon.tech/)
[![Prisma](https://img.shields.io/badge/Prisma-7.x-2D3748?style=flat&logo=prisma&logoColor=white)](https://www.prisma.io/)
[![Google Gemini](https://img.shields.io/badge/Google_Gemini-Flash__Lite_Cascade-4285F4?style=flat&logo=googlegemini&logoColor=white)](https://ai.google.dev/)
[![Redis](https://img.shields.io/badge/Redis-Upstash-DC382D?style=flat&logo=redis&logoColor=white)](https://upstash.com/)
[![Security](https://img.shields.io/badge/Security-AES--256--GCM-4C5FA0?style=flat&logo=shield&logoColor=white)](https://en.wikipedia.org/wiki/Galois/Counter_Mode)
[![Tests](https://img.shields.io/badge/Tests-41%2F41_Suites_Passing-success?style=flat)](scripts/run-tests.js)
[![Vercel](https://img.shields.io/badge/Frontend-Vercel-black?style=flat&logo=vercel&logoColor=white)](https://inforge-s.vercel.app/)
[![Render](https://img.shields.io/badge/Backend-Render-46E3B7?style=flat&logo=render&logoColor=white)](https://inforge-fgdb.onrender.com)

---

### 🌐 Live Production Deployment

| Service | Platform | Live URL | Description |
| :--- | :--- | :--- | :--- |
| **Frontend Web App** | Vercel Edge | [https://inforge-s.vercel.app](https://inforge-s.vercel.app) | Single Page Application (React 19, Tailwind v4, SPA routing) |
| **Backend Engine** | Render | [https://inforge-fgdb.onrender.com](https://inforge-fgdb.onrender.com) | Express 5 REST API + BullMQ background worker threads |
| **System Health** | Render | [https://inforge-fgdb.onrender.com/api/health](https://inforge-fgdb.onrender.com/api/health) | Live latency & circuit breaker telemetry for DB & Upstash Redis |

---

## 🌟 Executive Overview & The Core Invariant

Modern email volume drowns users in newsletters, cold pitches, and automated transactional receipts. Autonomous AI agents promise "auto-triage," but LLMs hallucinate, misclassify edge cases, and cannot be trusted with mutating real mailboxes without oversight.

**InForge** enforces a non-negotiable architectural boundary:

```
┌────────────────────────────────────────────────────────┐
│                   The Core Invariant                   │
│                                                        │
│  "The AI proposes. A deterministic Safety Engine       │
│   disposes. The AI never mutates Gmail directly."      │
└────────────────────────────────────────────────────────┘
```

```mermaid
flowchart TD
    subgraph External["External Cloud Infrastructure"]
        GoogleAPI["Google Gmail REST API (gmail.modify)"]
        GeminiAPI["Google Gemini API (3.5 & 3.1 Flash-Lite Cascade)"]
        PubSub["Google Cloud Pub/Sub"]
    end

    subgraph Server["InForge Backend Engine (Express 5 + Node.js)"]
        Vault["AES-256-GCM Token Vault<br/>(Encrypted Refresh Tokens)"]
        SyncEngine["Delta Sync Engine<br/>(historyId Cursor Advancement)"]
        ClassifierTier1["Tier-1 Deterministic Classifier<br/>(Rule 1 Precedence: PROTECTED > ALL)"]
        GeminiService["Tier-2 Gemini AI Service<br/>(Structured Output Zod Validation)"]
        SafetyEngine["Deterministic Safety Engine<br/>(Rules 1-6 Invariant Evaluation)"]
        ActionExec["Allowlisted Action Executor<br/>(Atomic Audit Snapshot & Execution)"]
        BodyProxy["In-Memory Body Proxy<br/>(format=FULL, Transient Stream)"]
    end

    subgraph Storage["Persistent & Ephemeral Data Stores"]
        NeonDB[("Neon PostgreSQL<br/>(Accounts, Metadata, Policies & AuditLog)")]
        RedisQueue[("Upstash Redis + BullMQ<br/>(Ephemeral Task Queue)")]
    end

    subgraph Client["Client Application (React 19 + Tailwind v4)"]
        InboxGrid["Responsive Inbox Grid<br/>(@[900px]:grid Reflow)"]
        Drawer["Adaptive Email Detail Drawer<br/>(480px Slide-Over / Bottom Sheet)"]
        TriageHub["Recommendations Hub<br/>(AI Proposal Cards with Concurrency Lock)"]
        UndoEngine["1-Click Rollback Engine<br/>(Dynamic Label Set Diffing)"]
    end

    GoogleAPI -->|"OAuth 2.0 Tokens"| Vault
    PubSub -->|"Mailbox Webhooks"| SyncEngine
    Vault -->|"Decrypt In-Memory"| SyncEngine
    SyncEngine -->|"Fetch New Messages"| GoogleAPI
    SyncEngine --> ClassifierTier1
    ClassifierTier1 -->|"UNCATEGORIZED Only"| GeminiService
    GeminiService --> GeminiAPI
    GeminiService --> SafetyEngine
    ClassifierTier1 --> SafetyEngine
    SafetyEngine -->|"DENY: Hard Veto / Block"| NeonDB
    SafetyEngine -->|"REQUIRE_APPROVAL: Persist Proposal"| NeonDB
    SafetyEngine -->|"ALLOW_AUTO: Auto-Execute"| ActionExec
    ActionExec -->|"Snapshot previousState & Mutate"| GoogleAPI
    ActionExec -->|"Commit Labels & AuditLog"| NeonDB

    Client -->|"1. List Paginated Emails & Recommendations"| NeonDB
    Client -->|"2. Approve Proposal - Atomic Lock"| ActionExec
    Drawer -->|"3. Request Email Body"| BodyProxy
    BodyProxy -->|"4. Fetch format=FULL live"| GoogleAPI
    BodyProxy -->|"5. Stream HTML/Text in Memory - Zero DB Writes"| Drawer
    UndoEngine -->|"6. Rollback Action"| ActionExec
```

Every action is governed by strict, fail-closed policy guardrails, backed by immutable audit logs, and features a 1-click **Undo** mechanism.

---

## 🛡️ Key Architectural Pillars

### 1. Zero-Persistence Email Body Architecture
InForge **never stores raw email bodies or HTML in persistent databases or browser localStorage**.
- Only normalized metadata, classifications, and sender trust metrics are persisted in Neon PostgreSQL.
- Email bodies are proxied on-demand live into transient memory via `GET /api/emails/:id/body` strictly when a user opens the inspection drawer.
- Closing the drawer immediately unmounts the workspace and triggers memory garbage collection.
- **Result:** Complete GDPR/privacy compliance and zero risk of sensitive mailbox body leakage from persistent storage breaches.

### 2. Tier-1 Deterministic Safety Engine (Rule 1 Precedence)
Over 80% of email triage is solved without burning LLM tokens or introducing latency:
- **Rule 1 (Always Wins):** Protected categories (`FINANCIAL`, `SECURITY_ALERT`, `LEGAL`, `EMPLOYMENT`, `GOVERNMENT`) are deterministically identified via RFC headers and regex keywords and tagged `isProtected = true`.
- **Precedence Hierarchy:** `PROTECTED` > `RECEIPT` > `NEWSLETTER` > `PERSONAL` > `UNCATEGORIZED`.
- Even if a newsletter unsubscribe header or receipt keyword is present on a bank statement or 2FA alert, Rule 1 guarantees it is unconditionally protected from automated archival or deletion.

```mermaid
flowchart TD
    Start["Incoming Ingested Email"] --> CheckR1{"Rule 1: Sensitive Signals?<br/>(2FA, Bank, Court, Payroll, .gov)"}
    
    CheckR1 -->|MATCH| Protected["PROTECTED (Rule 1 Wins)<br/>isProtected: true<br/>Guaranteed Safety Invariant"]
    CheckR1 -->|NO MATCH| CheckR2{"Rule 2: Receipt Indicators?<br/>(Order #, Invoice, Tracking)"}
    
    CheckR2 -->|MATCH| Receipt["RECEIPT<br/>Category: RECEIPT"]
    CheckR2 -->|NO MATCH| CheckR3{"Rule 3: Newsletter Signatures?<br/>(List-Unsubscribe, Bulk Header)"}
    
    CheckR3 -->|MATCH| Newsletter["NEWSLETTER<br/>Category: NEWSLETTER"]
    CheckR3 -->|NO MATCH| CheckR4{"Rule 4: Human Conversation?<br/>(Direct To/From, Re: Thread)"}
    
    CheckR4 -->|MATCH| Personal["PERSONAL<br/>Category: PERSONAL"]
    CheckR4 -->|NO MATCH| Uncategorized["UNCATEGORIZED<br/>Forwarded to Tier-2 AI (Flash Lite)"]
```

### 3. Tier-2 AI Intelligence & Two-Tier Model Cascade
For emails marked `UNCATEGORIZED` by Tier-1, InForge orchestrates a structured AI classification pipeline:
- **Two-Tier Model Cascade:** Primary `gemini-3.5-flash-lite` (500 RPD) with hot-standby fallback to `gemini-3.1-flash-lite` (500 RPD) with instantaneous failover upon HTTP 429 rate limits or HTTP 503 high-demand surges.
- **Strict Zod Structured Output Contract:** Enforces a rigid JSON schema (`category`, `protectedCategory`, `priority`, `confidence`, `riskLevel`, `suggestedActions`, `reason`).
- **Prompt Injection Neutralization:** Untrusted email payloads (subject, sender, snippet) are isolated inside structured JSON delimiters (`<email_metadata>`). The AI model physically cannot return executable scripts or free-form markdown commands.
- **Fail-Closed Principle:** Any schema parse failure, API timeout, or unconfigured state degrades gracefully to safe `UNCATEGORIZED` with 0.0 confidence and mandatory manual review (`REQUIRE_APPROVAL`).

### 4. Deterministic Safety Engine & Mathematical Invariants (Rules 1–7)
A pure, isolated decision algorithm (`evaluateSafetyDecision`) inspects every classification against user policies and database safety invariants before any mutation is permitted:
- **Rule 1 (Protected Category Mechanical Immunity):** Hard **`DENY`** on archiving or deleting bank statements, 2FA codes, court notices, payroll letters, or government correspondence—regardless of AI confidence.
- **Rule 2 (Permanent Deletion Hard Deny):** Permanent deletion (`TRASH` / Delete) is hard-denied across all automated routes in V1.
- **Rule 3 (Critical Risk Hard Deny):** Any action on a message evaluated at `CRITICAL` risk is hard-denied (**`DENY`**).
- **Rule 4 (Confidence Gating):** Proposals with confidence strictly below policy threshold (default 0.90) are routed to human review (**`REQUIRE_APPROVAL`**).
- **Rule 5 (Action Allowlist):** Actions not in the user's policy allowlist are routed to human review (**`REQUIRE_APPROVAL`**).
- **Rule 6 (High-Confidence Automation):** Non-protected, allowlisted actions with confidence $\ge$ threshold are cleared for auto-execution (**`ALLOW_AUTO`**).
- **Rule 7 (Draft-Only Invariant):** AI-generated reply suggestions are saved strictly as native Gmail Drafts via `users.drafts.create` (or previewed in-app). InForge NEVER automatically sends an email.
- **Advisory Sender Trust Invariant:** Sender trust scores (bounded EMA $w=0.1$) are strictly informational indicators and Clean Center suggestion filters. Trust scores NEVER alter Safety Engine decisions, and NEVER trigger or escalate any action to `ALLOW_AUTO`.

### 5. Reversible Action Execution & 1-Click Rollback State Machine
The action execution layer bridges deterministic safety decisions with Google's Gmail API:
- **Least-Privilege Mutation Scope:** Uses `gmail.modify` for label add/remove, archiving (INBOX removal), and mark-read/unread, while strictly avoiding `mail.google.com` (full delete/send).
- **Pre-Mutation Snapshotting:** Captures `{ labels: currentLabels, isRead: boolean }` into `AuditLog.previousState` before dispatching any mutation to Gmail.
- **Atomic Concurrency Commit:** Transitions `ActionProposal.status = 'EXECUTED'`, updates `EmailRecord.labels`, and writes `AuditLog` in a single atomic PostgreSQL `$transaction`.
- **Dynamic Set Diffing in Rollback:** `rollbackAction()` computes the minimal symmetric set difference (`addLabelIds` and `removeLabelIds`) between `desiredLabels` and `currentLabels`, restoring original state without clobbering third-party mobile or filter label edits. Idempotent and ownership-guarded against double-undo requests.

### 6. Recommendations & Concurrency-Safe REST APIs
Exposes authenticated REST endpoints with database-level race condition guards:
- **Atomic Double-Approval Protection:** Conditional update (`UPDATE "ActionProposal" SET status = 'APPROVED' WHERE id = :id AND status = 'PROPOSED' AND decision = 'REQUIRE_APPROVAL'`) returns **HTTP 409 Conflict** if two browser tabs approve simultaneously.
- **DENY Invariant Bypass Prevention:** Rejects any attempt to approve a proposal with `decision === 'DENY'` with **HTTP 403 Forbidden**, ensuring human endpoints cannot override Rule 1 / Rule 2 invariants.
- **Safety Policy Management:** Exposes `/api/safety/policies`, auto-seeding the 5 core categories and rejecting any attempt to add `TRASH` to `allowedActions` with **HTTP 400 Bad Request**.

### 7. Clean Center with Deterministic Dry-Run Simulation
Solves user hesitation during batch triage with complete mathematical transparency:
- **Pure Mutation Calculator:** Simulates before-and-after Gmail label changes (`+InForge/{category}`, `-INBOX`, `-UNREAD`) before any network request touches Google.
- **Rule 1 Protection Quarantine:** Protected financial or security alerts are segregated into an immune list with 0 planned mutations, visually warning the user.
- **Accessible Impact Modal:** Built with WAI-ARIA 1.2 dialog semantics, focus-trapping (`Tab`/`Shift+Tab`), `Escape` dismiss, and background scroll locking.

### 8. Safety Center & Confidence Control Plane
Provides an intuitive settings interface allowing users to adjust automation aggressiveness without compromising hard invariants:
- **Configurable Risk Thresholds:** Per-category confidence sliders ($0.50$ to $0.99$) and category shield toggles.
- **Immutable Rule 2 Enforcer:** `TRASH` is permanently locked and visually branded as forbidden. Any API payload attempting to add `TRASH` is rejected with **HTTP 400 Bad Request**.

### 9. Action History Timeline & Atomic CAS 1-Click Undo
Guarantees absolute, mathematical reversibility for all mailbox mutations:
- **Immutable Audit Ledger:** Captures exact pre-mutation label arrays into `AuditLog.previousState`.
- **Atomic Compare-And-Swap (CAS) Concurrency Guard:** `prisma.auditLog.updateMany({ where: { id, reverted: false }, data: { reverted: true } })` claims the rollback *before* dispatching external Gmail calls. Concurrent double-undo clicks are immediately rejected with **HTTP 409 Conflict**, preventing duplicate Gmail API mutations.
- **Dynamic Set Diffing:** Computes the minimal symmetric label difference, safely restoring previous states without clobbering third-party mobile or web client changes.

### 10. Strict 5-Layer Client Separation
The frontend enforces strict division of responsibilities across five decoupled tiers:

```mermaid
graph TD
    subgraph Layer1["Layer 1: View / Presentation"]
        InboxPage["InboxPage.jsx"]
        EmailDrawer["EmailDetailDrawer.jsx"]
        EmailRow["EmailRow.jsx"]
        Skeletons["Skeleton.jsx (Luxury Custom Skeletons)"]
    end

    subgraph Layer2["Layer 2: Custom Hooks"]
        useEmails["useEmails.js (Debounce, Cursor Pagination)"]
        useSync["useSync.js (Polling & Orchestration)"]
        useAuth["useAuth.js (Session Workflows & Error Normalization)"]
    end

    subgraph Layer3["Layer 3: Global Context State"]
        AuthContext["AuthContext.jsx (Single Source of Truth)"]
        SyncContext["SyncContext.jsx (Active Sync State)"]
        ThemeContext["ThemeContext.jsx (Forge Dual-Theme Engine)"]
    end

    subgraph Layer4["Layer 4: Pure API Services"]
        emailsApi["emails.api.js (AbortSignal Support)"]
        syncApi["sync.api.js (Manual Sync & Status Poll)"]
        authApi["auth.api.js (OAuth URL & Session)"]
    end

    subgraph Layer5["Layer 5: Transport Layer"]
        clientJs["client.js (Axios Instance, withCredentials, 401 Logout Interceptor)"]
    end

    Layer1 --> Layer2
    Layer2 --> Layer3
    Layer2 --> Layer4
    Layer3 --> Layer4
    Layer4 --> Layer5
    Layer5 -->|HTTP withCredentials: true| ServerAPI["Express 5 Server (/api/*)"]
```

### 11. "The Forge" Visual Identity & 60 FPS Micro-Interactions
Replaces generic slate/sky templates with a bespoke, purposeful industrial design language:
- **Slate Navy & Tempered Steel Palette:** Cool tones (`--steel`) indicate automated or protected items; deep slate navy (`--accent-primary`) represents primary interactions and active controls; `--brass` signals sender trust.
- **Committed Typography:** `Plus Jakarta Sans` (authoritative display headlines), `Hanken Grotesk` (clean grotesque UI body), and `IBM Plex Mono` (data metrics, timestamps, and IDs).
- **Container-Query Reflow:** Inbox rows reflow dynamically based on container slot width (`@[900px]:grid`), reflowing seamlessly between 4-column desktop tables and mobile stacked cards regardless of sidebar state.
- **Touch Ergonomics:** Strictly enforced $\ge$44px touch targets (`.touch-target`) and iOS notch safe areas (`.safe-bottom`).
- **GPU Compositing:** All transitions animate strictly on `opacity` and `transform` (`var(--ease-fade)`, `var(--ease-drawer)`), maintaining 60 FPS on budget hardware.

### 12. Multi-Variant Luxury Skeleton System
Provides tailored, elegant loading states with dynamic status banners and context-aware messaging:
- **`SkeletonDrawer`**: Streams email bodies in memory (*"Streaming encrypted body in-memory..."*, *"Zero database persistence active"*).
- **`SkeletonShell`**: Session verification shell for protected routes (*"Verifying cryptographic session..."*).
- **`SkeletonAuth`**: Centered luxury card for Google OAuth login redirects and logout transitions.
- **`SkeletonTable` & `SkeletonRow`**: Category-specific contextual banners for filtering and search.
- **`SkeletonSync`**: Compact card for live background sync progress.

---

## 📂 Repository Structure

```
InForge/
├── client/                     # Frontend Application (React 19 + Tailwind v4 + Vite)
│   ├── src/
│   │   ├── api/                # client.js, accounts.api.js, auth.api.js, emails.api.js, recommendations.api.js, safety.api.js, audit.api.js
│   │   ├── components/
│   │   │   ├── inbox/          # EmailList, EmailRow, EmailDetailDrawer, CategoryFilters
│   │   │   ├── recommendations/# ProposalCard, DryRunModal, BatchActionBar
│   │   │   ├── safety/         # PolicyToggleCard, ConfidenceSlider
│   │   │   ├── audit/          # AuditTimelineItem
│   │   │   ├── layout/         # Sidebar, Header, MobileNav, Navbar, Footer, ScrollToTop, SyncIndicator
│   │   │   ├── marketing/      # ComparisonTable (AI vs InForge Matrix)
│   │   │   └── ui/             # Skeleton, Badge, Button, Modal, Card
│   │   ├── context/            # Layer 3 Context providers (Auth, Sync, Theme)
│   │   ├── hooks/              # Layer 2 Custom hooks (useAuth, useEmails, useSync, useTheme, useRecommendations)
│   │   ├── pages/              # LandingPage, HowItWorksPage, TermsPage, PrivacyPage, LoginPage, InboxPage, RecommendationsPage, CleanCenterPage, SafetyCenterPage, AuditLogPage
│   │   ├── routes/             # ProtectedRoute, PublicLayout, AppRoutes
│   │   ├── utils/              # Single source of truth constants (NAV_ITEMS)
│   │   ├── App.jsx             # Root provider hierarchy with ScrollToTop
│   │   └── index.css           # 4-Layer Tailwind v4 architecture with --accent-primary tokens
│   ├── vercel.json             # Vercel SPA routing and deep-link rewrite configuration
│   └── vite.config.js          # Proxy and build configuration
├── server/                     # Backend API & Worker Engine (Express 5 + Prisma)
│   ├── prisma/
│   │   └── schema.prisma       # 10-table consolidated schema (Neon PostgreSQL)
│   ├── src/
│   │   ├── config/             # env.js, gemini.js, redis.js
│   │   ├── controllers/        # auth, accounts, sync, emails, recommendations, safety, audit
│   │   ├── middlewares/        # auth, error, rateLimit, and zod validation middlewares
│   │   ├── routes/             # auth, accounts, sync, emails, recommendations, safety, audit
│   │   ├── schemas/            # ai.schema.js (Zod Gemini structured output contract)
│   │   ├── services/           # classifier, gemini, safetyEngine, actions, audit, crypto, gmail, sync
│   │   ├── utils/              # Unified API response envelopes, circuit breaker
│   │   ├── workers/            # BullMQ background workers (sync.worker.js, classify.worker.js)
│   │   └── app.js              # Express 5 application setup
├── phases/                     # Granular technical execution specifications (PHASE1.md, PHASE2.md, PHASE3.md, PHASE3_LEARNING.md)
├── scripts/                    # Automated test harness & validation suites
│   ├── run-tests.js            # Unified test runner
│   └── tests/
│       ├── phase1/             # 13 complete Phase 1 regression test suites (1.3 to 1.14 + hardening)
│       └── phase2/             # 8 complete Phase 2 test suites (2.1 to 2.8)
├── PRD.md                      # Product Requirements Document
├── REQUIREMENTS.md             # System Requirements & Invariants
├── Plan.md                     # High-level roadmap & progress tracker
├── DEVLOG.md                   # Append-only engineering log & ADRs
└── INTERVIEW_PREP.md           # MAANG-style system design & behavioral interview knowledge base
```

---

## 🚀 Quickstart & Installation

### 1. Prerequisites
- **Node.js** $\ge$ v20.x
- **PostgreSQL** (e.g. [Neon Serverless](https://neon.tech/))
- **Redis** (e.g. [Upstash Redis](https://upstash.com/))
- **Google Cloud Console**: OAuth 2.0 Web Client credentials with `gmail.readonly` and `gmail.modify` scopes enabled.

### 2. Environment Configuration
Create environment files from templates:

```bash
# In the repository root
cp .env.example .env

# In server/
cp server/.env.example server/.env
```

Key environment variables in `server/.env`:
```ini
PORT=3000
DATABASE_URL="postgresql://user:password@neon-db-host/neondb?sslmode=require"
DIRECT_URL="postgresql://user:password@neon-db-host/neondb?sslmode=require"
REDIS_URL="rediss://default:token@upstash-host:6379"

# Cryptography & Sessions
ENCRYPTION_KEY="<32-byte-hex-string-for-aes-256-gcm>"
JWT_SECRET="<random-secure-jwt-secret>"

# Google OAuth 2.0 (gmail.readonly + gmail.modify)
GOOGLE_CLIENT_ID="<your-google-client-id>"
GOOGLE_CLIENT_SECRET="<your-google-client-secret>"
GOOGLE_REDIRECT_URI="http://localhost:3000/api/auth/google/callback"

# Google Gemini AI (Tier-2 Classification)
GEMINI_API_KEY="<your-google-ai-studio-api-key>"
```

### 3. Database Migration
Deploy the Prisma schema to PostgreSQL:

```bash
cd server
npm install
npx prisma generate
npx prisma db push
cd ..
```

### 4. Database migrations (important)

The schema is managed ONLY through Prisma migrations in `server/prisma/migrations`:

```bash
cd server
npx prisma migrate deploy     # apply pending migrations (safe, non-interactive; what production runs)
npx prisma migrate status     # must say "Database schema is up to date!"
```

- **Never use `prisma db push` against a shared or production database.** It changes the schema without
  recording a migration, which makes `migrate deploy` fail later with "already exists". (This happened once
  and was repaired by baselining with `prisma migrate resolve --applied <name>`; see DEVLOG ADR-028.)
- To change the schema: edit `schema.prisma`, write a new migration, run `migrate deploy`, then verify with
  `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` (exit 0 = no drift).
- **Render build command:** `npm install && npx prisma generate && npx prisma migrate deploy`, so every deploy
  applies migrations before the new code starts.
- Use a different `BULLMQ_PREFIX` locally (e.g. `bull-dev`) than in production when both share one Redis.

### 5. Running the Development Servers

**Start the Backend Server:**
```bash
cd server
npm run dev
# Server boots on http://localhost:3000
```

**Start the Frontend Client:**
```bash
cd client
npm install
npm run dev
# Client runs on http://localhost:5173
```

---

## 🧪 Automated Testing Suite

InForge maintains an adversarial, zero-compromise automated test suite validating security, cryptographic boundaries, race conditions, and responsiveness:

```bash
# Run all Phase 1 regression suites (13 suites, 100+ assertions)
node scripts/run-tests.js --phase=1

# Run all Phase 2 AI & Safety Engine suites (8 suites, 60+ assertions)
node scripts/run-tests.js --phase=2

# Run Phase 3 async queue, reliability & hardening suites (9 suites, 100+ assertions)
node scripts/run-tests.js --phase=3

# Run full regression test suite (41 suites, 300+ assertions)
node scripts/run-tests.js

# Run a specific subphase test
node scripts/run-tests.js --test=4.8   # Phase 4.8 launch verification (registry, docs, workers, health)
node scripts/run-tests.js --test=4.7   # Phase 4.7 Origin check, rate limits & chaos regression suite
node scripts/run-tests.js --test=4.6   # Phase 4.6 Analytics dashboard and sender memory UI
node scripts/run-tests.js --test=4.5   # Phase 4.5 Reply Radar studio and AI composer UI
node scripts/run-tests.js --test=4.4h   # Phase 4.1-4.4 real-queue/real-DB hardening suite
node scripts/run-tests.js --test=4.4v   # Live-audit fixes (labels, ingest filter, approve, API hardening)
node scripts/run-tests.js --test=4.4c   # Client guarantees (no sparkles, 12px text, honest copy, CSP hash)
node scripts/run-tests.js --test=3.9
```

### Automated Verification Matrix:
| Test Domain | Verified Architecture & Invariants |
| :--- | :--- |
| **Cryptographic Token Vault** | 16-byte IV randomization, AES-256-GCM authTag validation, tampered ciphertext rejection. |
| **OAuth 2.0 & Session Security** | Least-privilege scopes (`gmail.readonly` + `gmail.modify`), HTTP-only JWT cookies, zero credential leakage. |
| **Gmail API & Silent Token Refresh** | RFC 2047 MIME decoding, exponential backoff with jitter, `invalid_grant` disconnect. |
| **Delta Sync Engine & History Cursor** | Idempotent upsert, `historyId` cursor advancement, 5-minute stale lock breakout. |
| **Tier-1 Deterministic Classifier** | Rule 1 precedence (`PROTECTED` > all), 5 sensitive categories, direct DB persistence. |
| **Emails API & Live Body Proxy** | In-memory transient streaming with ZERO DB writes, cross-user 404 isolation. |
| **Design System & Theme Engine** | 4-layer CSS architecture, token invariance, inline anti-FOUC, reduced-motion. |
| **Authenticated Shell & Guard** | `@container` layout, mobile nav $\ge$44px touch targets, zero-throw public fallback. |
| **Inbox Grid & WAI-ARIA Semantics** | `@[900px]:grid` container reflow, table/row ARIA semantics, custom luxury skeletons. |
| **Adaptive Detail Drawer** | 480px slide-over / bottom sheet, dialog accessibility, immediate memory garbage collection. |
| **Public Marketing Experience** | PublicLayout shell, auth-aware Navbar, ComparisonTable matrix, 3-state safety policies. |
| **Onboarding & Resilient States** | FirstSyncProgress backfill, ReconnectBanner recovery, OAuth cancel handling, modular EmptyState. |
| **Gemini AI Service & Cascade (2.1)** | Zod schema validation, two-tier model failover (3.5 $\to$ 3.1 Flash-Lite) on 429/503, prompt injection boundary isolation, fail-closed fallback. |
| **Deterministic Safety Engine (2.2)** | Pure-function Rules 1–6 evaluation, Rule 1 mechanical immunity (`DENY` on financial/2FA alerts), Rule 2 `TRASH` veto, adversarial Tier-1 override. |
| **Action Execution & Rollback (2.3)** | Allowlisted mutation execution (`LABEL`, `ARCHIVE`, `MARK_READ`), pre-mutation `AuditLog.previousState` snapshotting, dynamic label diff rollback, idempotency. |
| **REST APIs & Concurrency Guards (2.4)** | Atomic double-approval conditional update (HTTP 409), Rule 1/2 human approval bypass prevention (HTTP 403 Forbidden on `DENY`), safety policy `TRASH` rejection (HTTP 400). |
| **Recommendations Hub & AI Triage Cards (2.5)** | ProposalCard layout & confidence indicators, optimistic action updates, concurrent double-approval rejection handling, batch action bar selection, reason tooltip & policy badge rendering. |
| **Clean Center & Dry-Run Simulation (2.6)** | Pure mutation calculation (`+InForge/{category}`, `-INBOX`, `-UNREAD`), Rule 1 protected quarantine with 0 mutations, accessible impact modal (WAI-ARIA dialog, focus trap, Escape key), batch execution dispatch. |
| **Safety Center Policy Management (2.7)** | PolicyToggleCard state transitions, per-category confidence threshold sliders ($0.50$–$0.99$), immutable Rule 2 `TRASH` lock (client & server rejection), live policy sync without page reload. |
| **Action History Timeline & 1-Click Undo (2.8)** | AuditTimelineItem chronological rendering, pre-mutation state reconstruction, atomic Compare-And-Swap (CAS) double-undo claim prevention (HTTP 409 Conflict), dynamic label set diffing, single-winner Gmail mutation guarantee. |
| **Redis Infrastructure & Circuit Breaker (3.1)** | Capped exponential backoff reconnection ($\le 3000\text{ms}$), 3-state circuit breaker (`CLOSED` / `OPEN` / `HALF_OPEN`), $<1\text{ms}$ fail-fast degradation on failure threshold, non-crashing socket resilience, live Upstash TLS probe, `/api/health` status reporting. |
| **BullMQ Queue Scaffold & Multi-Worker (3.2)** | 5 segregated queues (`sync`, `classify`, `actions`, `unsubscribe`, `maintenance`) eliminating HoL blocking, TTL/count retention policies, queue depth & telemetry inspection, pause/resume controls, worker error isolation, graceful shutdown lifecycle with 10s worker drain and connection teardown. |
| **Async Delta Sync & Concurrency Control (3.3)** | Distributed Redis mutex locking (`SET NX EX` + atomic Lua script release) enforcing 1 sync worker per account, fast `HTTP 202 Accepted` response contract, automatic stale lock recovery (5m TTL), live status probe (`isLockActive`), and concurrent job coalescing. |
| **Async AI Classification Queue (3.4)** | Rate-limited BullMQ worker pool (`concurrency: 2`), decoupled inference ingestion, atomic `EmailClassification` & `ActionProposal` persistence, Safety Engine Rule 1 mechanical immunity override (`DENY`), Tier-1 protection precedence, and fail-closed fallback. |
| **Actions Queue & Idempotency (3.5)** | Offloads Gmail mutations (`ARCHIVE`, `LABEL`, `MARK_READ`) to a BullMQ worker pool (`concurrency: 5`), SHA-256 idempotency keys (`proposalId:actionType:userId`), owner-aware Redis claim (`PROCESSING:<jobId>`, `SET NX EX 300`) so a crashed worker's redelivery resumes instead of skipping, DB compare-and-swap commit (exactly one `AuditLog` per execution), tenant-integrity check of job payloads, Rule 1 `DENY` fatal mechanical immunity, failed approvals released back to `PROPOSED`, and pre-mutation snapshots for 1-click Undo. |
| **Reliability Engine & DLQ (3.6)** | Transient vs permanent error classification (Google's HTTP 403 `rateLimitExceeded` is retryable), bounded jitter backoff ($\le 30000\text{ms}$) wired through `settings.backoffStrategy`, permanent errors converted to `UnrecoverableError` (never retried), immediate dead-lettering, Redis Dead-Letter Queue persistence, and an **admin-only** REST API (`ADMIN_EMAILS` allowlist, fail-closed) with queue/job-id validation. |
| **Pub/Sub Real-Time Push Webhook (3.7)** | Base64 notification decoding, fail-closed timing-safe token verification (HTTP 401 on forged pushes or when no token is configured), Redis notification deduplication (`pubsub:dedup:<sha256>`, 10-minute TTL, released if handling fails so Google's retry is not lost), fast acknowledgment (HTTP 202; ~480 ms measured cross-internet, sub-200 ms is the unverified same-region target), prioritized BullMQ sync dispatch, and safe HTTP 200 handling of unknown mailboxes. |
| **Watch Maintenance & Unsubscribe Suite (3.8)** | Proactive Gmail 7-day watch lease renewal (2-day lookahead; never touches the delta-sync cursor), idempotent BullMQ Job Scheduler (03:00 UTC) plus on-boot scan and on-connect registration, RFC 2369 / RFC 8058 parsing, SSRF-safe delivery (https/443 only, private ranges blocked at DNS-connect time, per-hop redirect validation), CRLF-injection-proof mailto, mechanism validation, idempotent confirms, `EXECUTED` only after a real delivery, immutable AuditLog, and the accessible WAI-ARIA UnsubscribeModal. |
| **Production Hardening (3.9)** | Drives **real BullMQ workers**: Safety `DENY` runs exactly once, transient errors retry with jitter, exhaustion dead-letters; SSRF/CRLF adversarial inputs; admin authorization; concurrent-execution CAS; crash-redelivery resume; tenant mismatch rejection; all five workers wired at boot; end-to-end unsubscribe and maintenance jobs through real queues; fixtures purged on teardown. |
| **Reply Radar Schema & Data Access Layer (4.1)** | CUID primary key generation across all models, atomic `(accountId, threadId)` upsert with cascade deletion, `DraftProposal` one-to-one constraint, zero-persistence draft body clearing, bounded EMA trust score progression ($w=0.1$) with daily newsletter anti-farming cap, and idempotent `InboxHealthReport` aggregation normalized to Sunday 00:00 UTC. |
| **Reply Radar Detection & AI Draft Engine (4.2)** | Deterministic urgency scoring (`CRITICAL`, `TODAY`, `THIS_WEEK`, `FLEXIBLE`), lazy thread state inspection via Gmail `threads.get format=METADATA` (detecting owner replies), injection-safe RFC 5322 MIME builder (`mime.js`), BullMQ `reply.worker.js` with transient in-memory body fetch ($\le 4\text{k}$ chars, never persisted), Gemini structured output draft generation, Redis daily draft cap guard (`DRAFT_DAILY_CAP`), and native Gmail draft creation (`drafts.create`) with immediate DB body clearing and static Rule 7 invariant verification (0 send calls). |
| **Bounded EMA Sender Trust & Overrides (4.3)** | Bounded exponential moving average ($w=0.1$, clamped to $[0.0, 1.0]$), anti-farming calendar day rate limit (at most 1 `AUTO_NEWSLETTER` signal per sender per UTC day), user interaction signals (`SAFE`, `SPAM`, `APPROVE`, `REJECT`), hard invariant property verification (trust scores and `ALWAYS_TRUST` NEVER loosen Safety Engine decisions), restrictive override immunity (`ALWAYS_PROTECT` forces Rule 1 `DENY`), paginated domain search, and strict multi-tenant isolation. |
| **Inbox Health Analytics Engine & Aggregator (4.4)** | Idempotent weekly report aggregation on `(accountId, weekOf)` across Sunday 00:00 UTC calendar windows, exact statistical median calculation for reply velocity hours, automated computation of clean rate, reply backlog, and estimated time saved ($15\text{s}/\text{action} + 60\text{s}/\text{draft}$), BullMQ weekly job scheduler (`0 0 * * 0`, UTC), Zero-Persistence Invariant 2 (automatic 14-day draft body purging), REST APIs with on-demand fallback backfill, and strict multi-tenant 404 isolation. |
| **Reply Radar Studio & AI Draft Composer (4.5)** | Full WAI-ARIA accessible modal (`role="dialog"`, `aria-modal="true"`, focus trap, Escape dismiss), tone chips (`PROFESSIONAL`, `DIRECT`, `CASUAL`, `FORMAL`), asynchronous draft status polling with backoff, editable draft subject and body, prominent Rule 7 guarantee ("InForge never sends — you send it from Gmail."), zero layout shift skeletons, urgency filter tabs, $\ge 44\text{px}$ touch targets, and zero sparkle icons. |
| **Analytics Dashboard & Sender Memory (4.6)** | Recharts-driven Area & Bar weekly volume timeseries, Two-slice donut (newsletters vs other mail) with a Handled KPI, Forge metric stat cards with estimation disclaimers ($15\text{s}/\text{action} + 60\text{s}/\text{draft}$), paginated sender table with advisory trust scores, always-protect / always-trust controls, and plain-language copy that trust never loosens the Safety Engine, and bundle splitting via `React.lazy` (Recharts isolated to 433 kB chunk). |
| **Security Hardening & Chaos Suite (4.7)** | State-changing Origin verification (`requireTrustedOrigin`) with cross-site and null origin blocking, draft save rate limiting, P2002 concurrent thread upsert retry resilience, 8-way concurrent draft burst coalescing, upstream Gmail 503 outage resilience without state corruption, and rigorous zero-persistence audit across all 13 PostgreSQL tables, BullMQ queues, and logs. |
| **Launch Verification (4.8)** | Suite registry integrity (unique ids, every file present), docs quote the real suite count, `server.js` starts all 6 workers, live health probe against the database, plan fully checked off. |

### Measured performance (live deployment, not design targets)

| Measurement | Result | When / how |
|---|---|---|
| API `/api/health`, warm | ~140 ms median (6 calls) | 2026-10-07, from the developer's machine over the internet |
| API cold start after idle | ~34 s on the first request | 2026-10-07; Render free tier sleeps when idle |
| Database / Redis latency reported by the probe | 5 ms / 2 ms | `/api/health` payload, 2026-10-07 |
| Web app first load / repeat | ~0.8 s / ~0.1 to 0.3 s | 2026-10-07, Vercel |
| New email to appearing in the app (real Gmail push) | ~16 s | live test, 2026-10-04 |
| Gemini draft generation / save to Gmail drafts | ~2.3 s / ~2.3 s | live test, 2026-10-04 |
| Approve then undo an archive on a real message | both succeed | live test, 2026-10-04 |

---

## 🔒 Security & Privacy Standards

- **The Core Invariant:** The AI proposes; the deterministic Safety Engine disposes. The AI never mutates Gmail directly.
- **AES-256-GCM Token Vault:** Refresh tokens are never stored in plaintext. Encrypted using random 16-byte initialization vectors and verified with 16-byte authentication tags before decryption.
- **Least-Privilege Scopes:** V1 requests `gmail.readonly` and `gmail.modify` (label mutations and archiving). Unrestricted super-scopes (`mail.google.com`) and permanent deletion (`messages.delete`) are strictly excluded at both protocol and application levels.
- **Untrusted Header Handling:** URLs from `List-Unsubscribe` headers are only dereferenced through an SSRF-safe client (https/443, no credentials, private/loopback/link-local/mapped-IPv6 blocked inside the DNS lookup to defeat rebinding, every redirect re-validated); mailto values are CR/LF-stripped and encoded so email header injection is impossible.
- **Operator Access & Fail-Closed Defaults:** `/api/admin/*` is limited to the `ADMIN_EMAILS` allowlist (empty = nobody); the Pub/Sub webhook rejects every request unless `PUBSUB_VERIFICATION_TOKEN` is configured.
- **Human Approval Bypass Protection:** Proposals vetoed by the Safety Engine (`decision: 'DENY'`) can NEVER be approved by human users or API endpoints (rejected with HTTP 403 Forbidden).
- **Concurrency & Race Condition Safety:** Approval actions utilize database-level atomic conditional updates (`UPDATE ... WHERE status = 'PROPOSED'`) and undo actions utilize atomic Compare-And-Swap (CAS) state claims (`UPDATE ... WHERE id = :id AND reverted = false`), guaranteeing single-winner execution and returning HTTP 409 Conflict to concurrent requests before any external Gmail mutation is initiated.
- **Draft-Only Email Replies (Rule 7):** Under no circumstances does InForge invoke `users.messages.send` or `users.drafts.send` for email replies. All generated drafts require explicit human review and dispatch from native Gmail.
- **Unified API Response Envelope:**
  - Success: `{ "success": true, "message": "...", "data": { ... } }`
  - Failure: `{ "success": false, "message": "...", "errors": [ ... ] }`
  - Internal database IDs (`__v`, raw stack traces, foreign keys) are never leaked to public responses.

---

## 👤 Author & Architecture

**Author:** Sahil Sameer Siddique  
**Repository:** [SahilSameer18/InForge](https://github.com/SahilSameer18/InForge)  
**License:** Private / Proprietary (All rights reserved)

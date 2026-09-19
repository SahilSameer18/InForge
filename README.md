# InForge ⚡

> **Production-grade event-driven Gmail safety and automation platform with deterministic zero-persistence body architecture.**

[![Node.js](https://img.shields.io/badge/Node.js-v20+-339933?style=flat&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-5.x-000000?style=flat&logo=express&logoColor=white)](https://expressjs.com/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat&logo=react&logoColor=black)](https://react.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind-v4-38B2AC?style=flat&logo=tailwind-css&logoColor=white)](https://tailwindcss.com/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Neon_Serverless-4169E1?style=flat&logo=postgresql&logoColor=white)](https://neon.tech/)
[![Prisma](https://img.shields.io/badge/Prisma-7.x-2D3748?style=flat&logo=prisma&logoColor=white)](https://www.prisma.io/)
[![Redis](https://img.shields.io/badge/Redis-Upstash-DC382D?style=flat&logo=redis&logoColor=white)](https://upstash.com/)
[![Security](https://img.shields.io/badge/Security-AES--256--GCM-D9481E?style=flat&logo=shield&logoColor=white)](https://en.wikipedia.org/wiki/Galois/Counter_Mode)
[![Tests](https://img.shields.io/badge/Tests-10%2F10_Suites_Passing-success?style=flat)](scripts/run-tests.js)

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
        GoogleAPI["Google Gmail REST API"]
        PubSub["Google Cloud Pub/Sub"]
    end

    subgraph Server["InForge Backend Engine (Express 5 + Node.js)"]
        Vault["AES-256-GCM Token Vault<br/>(Encrypted Refresh Tokens)"]
        SyncEngine["Delta Sync Engine<br/>(historyId Cursor Advancement)"]
        Classifier["Tier-1 Deterministic Classifier<br/>(Rule 1 Precedence: PROTECTED > ALL)"]
        BodyProxy["In-Memory Body Proxy<br/>(format=FULL, Transient Stream)"]
    end

    subgraph Storage["Persistent & Ephemeral Data Stores"]
        NeonDB[("Neon PostgreSQL<br/>(System of Record: Accounts & Metadata)")]
        RedisQueue[("Upstash Redis + BullMQ<br/>(Ephemeral Task Queue)")]
    end

    subgraph Client["Client Application (React 19 + Tailwind v4)"]
        InboxGrid["Responsive Inbox Grid<br/>(@[900px]:grid Reflow)"]
        Drawer["Adaptive Email Detail Drawer<br/>(480px Slide-Over / Bottom Sheet)"]
        LuxurySkeletons["Luxury Custom Skeletons<br/>(Contextual Status Banners)"]
    end

    GoogleAPI -->|OAuth 2.0 Tokens| Vault
    PubSub -->|Mailbox Webhooks| SyncEngine
    Vault -->|Decrypt In-Memory| SyncEngine
    SyncEngine -->|Fetch New Messages| GoogleAPI
    SyncEngine --> Classifier
    Classifier -->|Save Metadata ONLY| NeonDB
    SyncEngine -.->|Schedule Background Jobs| RedisQueue

    Client -->|1. List Paginated Emails| NeonDB
    Drawer -->|2. Request Email Body| BodyProxy
    BodyProxy -->|3. Fetch format=FULL live| GoogleAPI
    BodyProxy -->|4. Stream HTML/Text in Memory (Zero DB Writes)| Drawer
    InboxGrid --> LuxurySkeletons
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

### 3. Strict 5-Layer Client Separation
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
        clientJs["client.js (Axios Instance, withCredentials, 401 Refresh Queue)"]
    end

    Layer1 --> Layer2
    Layer2 --> Layer3
    Layer2 --> Layer4
    Layer3 --> Layer4
    Layer4 --> Layer5
    Layer5 -->|HTTP withCredentials: true| ServerAPI["Express 5 Server (/api/*)"]
```

### 4. "The Forge" Visual Identity & 60 FPS Micro-Interactions
Replaces generic slate/sky templates with a bespoke, purposeful design language:
- **Tempered Steel & Ember Palette:** Cool tones (`--steel`) indicate automated or protected items; heat tones (`--ember`) signal items requiring human review; `--brass` signals sender trust.
- **Committed Typography:** `Fraunces` (authoritative slab-serif headlines), `Hanken Grotesk` (clean grotesque UI body), and `IBM Plex Mono` (data metrics, timestamps, and IDs).
- **Container-Query Reflow:** Inbox rows reflow dynamically based on container slot width (`@[900px]:grid`), reflowing seamlessly between 4-column desktop tables and mobile stacked cards regardless of sidebar state.
- **Touch Ergonomics:** Strictly enforced $\ge$44px touch targets (`.touch-target`) and iOS notch safe areas (`.safe-bottom`).
- **GPU Compositing:** All transitions animate strictly on `opacity` and `transform` (`var(--ease-fade)`, `var(--ease-drawer)`), maintaining 60 FPS on budget hardware.

### 5. Multi-Variant Luxury Skeleton System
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
│   │   ├── api/                # Layer 5 (client.js) & Layer 4 API services
│   │   ├── components/
│   │   │   ├── inbox/          # EmailList, EmailRow, EmailDetailDrawer, CategoryFilters
│   │   │   ├── layout/         # Sidebar, Header, MobileNav, SyncIndicator
│   │   │   └── ui/             # Skeleton, Badge, Button
│   │   ├── context/            # Layer 3 Context providers (Auth, Sync, Theme)
│   │   ├── hooks/              # Layer 2 Custom hooks (useAuth, useEmails, useSync)
│   │   ├── pages/              # Layer 1 Page views (InboxPage, LoginPage)
│   │   ├── routes/             # ProtectedRoute, AppRoutes
│   │   ├── utils/              # Single source of truth constants (NAV_ITEMS)
│   │   ├── App.jsx             # Root provider hierarchy
│   │   └── index.css           # 4-Layer Tailwind v4 architecture
│   └── vite.config.js          # Proxy and build configuration
├── server/                     # Backend API & Worker Engine (Express 5 + Prisma)
│   ├── prisma/
│   │   └── schema.prisma       # 10-table consolidated schema (Neon PostgreSQL)
│   ├── src/
│   │   ├── controllers/        # auth, emails, sync controllers
│   │   ├── middlewares/        # auth, error, and zod validation middlewares
│   │   ├── routes/             # auth, emails, sync routes
│   │   ├── services/           # classifier, crypto, gmail, sync services
│   │   ├── utils/              # Unified API response envelopes
│   │   └── app.js              # Express 5 application setup
├── phases/                     # Granular technical execution specifications (PHASE1.md)
├── scripts/                    # Automated test harness & validation suites
│   ├── run-tests.js            # Unified test runner
│   └── tests/phase1/           # 10 rigorous, adversarial test suites (1.3 to 1.12)
├── PRD.md                      # Product Requirements Document
├── REQUIREMENTS.md             # System Requirements & Invariants
├── Plan.md                     # High-level roadmap & progress tracker
└── DEVLOG.md                   # Append-only engineering log & ADRs
```

---

## 🚀 Quickstart & Installation

### 1. Prerequisites
- **Node.js** $\ge$ v20.x
- **PostgreSQL** (e.g. [Neon Serverless](https://neon.tech/))
- **Redis** (e.g. [Upstash Redis](https://upstash.com/))
- **Google Cloud Console**: OAuth 2.0 Web Client credentials with `gmail.readonly` scope enabled.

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

# Google OAuth 2.0
GOOGLE_CLIENT_ID="<your-google-client-id>"
GOOGLE_CLIENT_SECRET="<your-google-client-secret>"
GOOGLE_REDIRECT_URI="http://localhost:3000/api/auth/google/callback"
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

### 4. Running the Development Servers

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
# Run the complete Phase 1 test harness (10 suites, 76 assertions)
node scripts/run-tests.js --phase=1

# Run a specific subphase test
node scripts/run-tests.js --test=1.12
```

### Registered Test Suites:
| Suite | Module | Verified Scenarios |
| :--- | :--- | :--- |
| **1.3** | `AES-256-GCM Crypto Vault` | 16-byte IV randomization, tampered ciphertext rejection, authTag validation. |
| **1.4** | `Google OAuth 2.0 & Session` | Canonical scopes, JWT cookie security, profile resolution, default policies. |
| **1.5** | `Gmail API & Token Refresh` | RFC 2047 MIME decoding, exponential backoff (429), `invalid_grant` disconnect. |
| **1.6** | `Gmail Delta Sync Engine` | Backfill ingestion, history cursor advancement, 5-min stale lock breakout. |
| **1.7** | `Deterministic Classifier` | Rule 1 conflict precedence, 5 categories, live Neon database persistence. |
| **1.8** | `Emails API & Live Body Proxy` | Cursor pagination, cross-user 404 isolation, zero DB writes during body streaming. |
| **1.9** | `Client Foundation & Theme` | 4-layer CSS, token namespacing, anti-FOUC script, reduced-motion standard. |
| **1.10** | `Authenticated Shell & Guard` | `@container` layout, mobile nav $\ge$44px touch targets, zero-throw public fallback. |
| **1.11** | `Responsive Grid & Skeletons` | Container-query reflow, WAI-ARIA table semantics, multi-variant skeletons. |
| **1.12** | `Adaptive Drawer & Live Sync` | 480px slide-over / bottom sheet, dialog accessibility, live in-memory body proxy. |

---

## 🔒 Security & Privacy Standards

- **AES-256-GCM Token Vault:** Refresh tokens are never stored in plaintext. Encrypted using random 16-byte initialization vectors and verified with 16-byte authentication tags before decryption.
- **Least-Privilege Scopes:** V1 strictly requests read-only permissions (`https://www.googleapis.com/auth/gmail.readonly`). Full send or delete permissions (`messages.delete`) are permanently excluded from V1.
- **Unified API Response Envelope:**
  - Success: `{ "success": true, "message": "...", "data": { ... } }`
  - Failure: `{ "success": false, "message": "...", "errors": [ ... ] }`
  - Internal database IDs (`__v`, raw stack traces, foreign keys) are never leaked to public responses.

---

## 🗺️ Roadmap & Current Status

- [x] **Subphase 1.1**: Database Schema & Neon PostgreSQL Provisioning
- [x] **Subphase 1.2**: Express 5 Core & Centralized Error Middleware
- [x] **Subphase 1.3**: AES-256-GCM Token Encryption Vault
- [x] **Subphase 1.4**: Google OAuth 2.0 Flow & Session Management
- [x] **Subphase 1.5**: Gmail API Service & Silent Token Refresh Mechanism
- [x] **Subphase 1.6**: Gmail Delta Sync Engine & History Cursor Architecture
- [x] **Subphase 1.7**: Tier-1 Deterministic Classifier Engine & Sync Integration
- [x] **Subphase 1.8**: Emails API Endpoints, Query Layer & Live Body Proxy
- [x] **Subphase 1.9**: Client Foundation, "The Forge" Palette & 4-Layer index.css
- [x] **Subphase 1.10**: Authenticated Shell, Session & Route Protection
- [x] **Subphase 1.11**: Responsive Grid Rows & Dual-Layout Skeleton Loaders
- [x] **Subphase 1.12**: Adaptive Detail Drawer, Live Sync Trigger & Luxury Skeletons
- [ ] **Subphase 1.13**: Public Marketing Zone & Auth Entry
- [ ] **Subphase 1.14**: Onboarding, Error & Reconnect States

---

## 👤 Author & Architecture

**Author:** Sahil Sameer Siddique  
**Repository:** [SahilSameer18/InForge](https://github.com/SahilSameer18/InForge)  
**License:** Private / Proprietary (All rights reserved)

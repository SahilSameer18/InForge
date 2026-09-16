# Engineering DevLog & Architecture Decision Records (ADR)

**Project:** InForge  
**Author:** Sahil Sameer Siddique  
**Tech Stack:** React 19 · Express 5 · PostgreSQL (Prisma) · Redis + BullMQ · Google Cloud Pub/Sub · Gemini 3.5 Flash lite 
**Repository Architecture:** Client/Server Decoupled (`/client` + `/server`)  

---

## 📑 Milestone Index

- [Entry 0.1: Project Inception & Technical Specification Baseline](#entry-01-project-inception--technical-specification-baseline)
- *[Upcoming] Step 1.1: Database Schema Migration & Prisma Initialization*
- *[Upcoming] Step 1.2: Google OAuth 2.0 Consent & AES-256 Token Vault*
- *[Upcoming] Step 1.3: Incremental Sync Engine & History Cursor Management*
- *[Upcoming] Step 1.4: Deterministic Tier-1 Rule Classifier*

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
  - Authored comprehensive **Product Requirements Document ([PRD.md](file:///c:/Users/HP/Desktop/New%20folder/PRD.md))** defining personas, functional breakdown (Parts 1–4), fail-closed philosophy, and success metrics.
  - Authored **Software Requirements Specification ([REQUIREMENTS.md](file:///c:/Users/HP/Desktop/New%20folder/REQUIREMENTS.md))** detailing system topology, unified API response contract, complete 10-model Prisma database schema, and AES-256-GCM cipher specs.
  - Configured git safety guards ([.gitignore](file:///c:/Users/HP/Desktop/New%20folder/.gitignore)) preventing secret and `node_modules` leakage.
  - Created standardized environment variable templates ([.env.example](file:///c:/Users/HP/Desktop/New%20folder/.env.example) and [server/.env.example](file:///c:/Users/HP/Desktop/New%20folder/server/.env.example)).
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
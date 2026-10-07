# InForge — Complete Project Directory & File Structure

This document defines the canonical file structure for both the `client/` and `server/` workspaces of **InForge**.

---

## 1. Client Architecture (`client/`)

A Vite 8 + React 19 + Tailwind CSS v4 single-page application built for high responsiveness, zero Cumulative Layout Shift (CLS), and smooth, hardware-accelerated micro-interactions.

```
client/
├── public/
│   ├── favicon.svg                    # InForge brand favicon
│   └── robots.txt
├── src/
│   ├── api/                           # Centralized HTTP services & API clients
│   │   ├── client.js                  # Axios instance (baseURL, withCredentials, 401 interceptor)
│   │   ├── auth.api.js                # /api/me, /api/auth/logout
│   │   ├── accounts.api.js            # /api/accounts (listing, disconnect /api/accounts/:id)
│   │   ├── emails.api.js              # /api/emails (listing, filters), manual sync trigger
│   │   ├── proposals.api.js           # /api/recommendations (approve, reject, bulk batch)
│   │   ├── actions.api.js             # /api/actions, /api/actions/:id/undo (Audit log & rollback)
│   │   ├── safety.api.js              # /api/rules (policies, category protection, confidence gate)
│   │   ├── replies.api.js             # /api/replies (Reply Radar threads & draft workflows)
│   │   ├── senders.api.js             # /api/senders (Sender profiles & reputation overrides)
│   │   └── analytics.api.js           # /api/analytics (Weekly health metrics & lifetime summary)
│   │
│   ├── assets/                        # SVGs, icons, illustrations, brand logos
│   │
│   ├── components/                    # Feature & UI Components
│   │   ├── ui/                        # Reusable Primitive Design System Elements
│   │   │   ├── Button.jsx             # Accessible button with variant, size & loading states
│   │   │   ├── Badge.jsx              # Category pills & protected shields
│   │   │   ├── Card.jsx               # Content card container with subtle border tokens
│   │   │   ├── Modal.jsx              # Accessible modal dialog with backdrop fade
│   │   │   ├── Skeleton.jsx           # Zero-CLS pulsing skeleton loaders (no layout shifts)
│   │   │   ├── Tooltip.jsx            # Lightweight hover tooltip
│   │   │   └── Table.jsx              # High-density data table wrapper
│   │   │
│   │   ├── layout/                    # Shell & Navigation Sub-components
│   │   │   ├── Navbar.jsx             # Public zone header navigation (auth-aware CTA)
│   │   │   ├── Footer.jsx             # Public zone minimal footer
│   │   │   ├── Sidebar.jsx            # Desktop collapsible navigation sidebar (Authenticated)
│   │   │   ├── Header.jsx             # App bar with user avatar, sync status & account switcher
│   │   │   ├── MobileNav.jsx          # Mobile bottom navigation bar (responsive mobile-first)
│   │   │   ├── ScrollToTop.jsx        # Route transition scroll restoration helper
│   │   │   └── SyncIndicator.jsx      # Live background sync indicator with pulse status
│   │   │
│   │   ├── marketing/                 # Public Marketing Components (Subphase 1.13)
│   │   │   └── ComparisonTable.jsx    # Differentiator: InForge safety vs typical opaque AI tools
│   │   │
│   │   ├── onboarding/                # Mailbox Onboarding Components (Subphase 1.14)
│   │   │   └── FirstSyncProgress.jsx  # Initial 250-email sync progress card (replaces empty table)
│   │   │
│   │   ├── feedback/                  # System Feedback & Alerts (Subphase 1.14)
│   │   │   ├── ReconnectBanner.jsx    # Global --rust alert banner for DISCONNECTED status
│   │   │   └── EmptyState.jsx         # Reusable zero-mail & filter empty state
│   │   │
│   │   ├── inbox/                     # Mailbox Views (Part 1)
│   │   │   ├── EmailList.jsx          # Responsive CSS Grid list container (ARIA table semantics)
│   │   │   ├── EmailRow.jsx           # Individual email row with category badge & sender
│   │   │   ├── CategoryFilters.jsx    # Quick-filter chips (All, Newsletters, Receipts, Protected)
│   │   │   └── EmailDetailDrawer.jsx  # Slide-over snippet & header inspection drawer
│   │   │
│   │   ├── triage/                    # AI Proposal Views (Part 2)
│   │   │   ├── ProposalCard.jsx       # AI action recommendation card (archive, trash, label)
│   │   │   ├── DryRunModal.jsx        # Impact simulation preview before bulk execution
│   │   │   └── BulkActionBar.jsx      # Floating bottom action bar for batch approvals
│   │   │
│   │   ├── history/                   # Action History & Undo (Part 2)
│   │   │   ├── AuditTimeline.jsx      # Chronological audit log of all automated & user actions
│   │   │   └── UndoButton.jsx         # 1-click rollback trigger with countdown timer
│   │   │
│   │   ├── safety/                    # Safety Guardrails (Part 2)
│   │   │   ├── PolicyRuleRow.jsx      # Protected category toggle (Finance, Legal, Receipts)
│   │   │   └── ConfidenceSlider.jsx   # AI confidence threshold slider (e.g. 85%)
│   │   │
│   │   ├── replies/                   # Reply Radar (Part 4)
│   │   │   ├── ReplyThreadCard.jsx    # Thread needing response with urgency indicator
│   │   │   └── DraftComposerModal.jsx # WAI-ARIA Gemini draft preview, tone selection & save to Gmail
│   │   │
│   │   ├── senders/                   # Sender Memory Management (Part 4)
│   │   │   ├── SenderMemoryManager.jsx # Advisory trust score table & override editor
│   │   │   └── SenderTrustBadge.jsx   # Visual trust pill (--brass / neutral)
│   │   │
│   │   └── analytics/                 # Inbox Health Dashboard (Part 4)
│   │       ├── VolumeChart.jsx        # Email volume & classification breakdown chart (Recharts)
│   │       ├── CategoryBreakdown.jsx  # Signal vs Noise ratio visualization
│   │       ├── ReplyVelocityCard.jsx  # Average response time indicator
│   │       └── MetricStatCard.jsx     # High-impact stat metric cards (time saved, clean rate)
│   │
│   ├── routes/                        # Layout Routing Shells (Two-Zone Architecture)
│   │   ├── PublicLayout.jsx           # Public Zone wrapper (Navbar + <Outlet /> + Footer)
│   │   └── ProtectedRoute.jsx         # Auth gate (redirects unauthenticated to /login)
│   │
│   ├── context/                       # Global React Context State
│   │   ├── AuthContext.jsx            # User session, profile & connected accounts (whole app)
│   │   ├── ThemeContext.jsx           # Dark / Light theme state with zero-FOUC localStorage
│   │   └── SyncContext.jsx            # Live sync state, polling & progress tracking
│   │
│   ├── hooks/                         # Custom React Hooks
│   │   ├── useAuth.js                 # Access AuthContext cleanly
│   │   ├── useTheme.js                # Access ThemeContext & toggle theme
│   │   ├── useSync.js                 # Polling sync state & manual sync triggers
│   │   ├── useEmails.js               # Email pagination, filters, & search
│   │   └── useDebounce.js             # High-performance search input debounce
│   │
│   ├── pages/                         # Top-level Route Pages
│   │   ├── LandingPage.jsx            # Public landing & "Connect with Google" OAuth CTA
│   │   ├── LoginPage.jsx              # Dedicated auth entry & OAuth error/cancel handling
│   │   ├── HowItWorksPage.jsx         # In-depth Safety Engine walkthrough & reference
│   │   ├── TermsPage.jsx              # Legal terms of service & read-only OAuth invariants
│   │   ├── PrivacyPage.jsx            # Data privacy & Google Limited Use policy disclosure
│   │   ├── NotFoundPage.jsx           # Accessible 404 error page
│   │   ├── InboxPage.jsx              # Main categorized mailbox view
│   │   ├── TriagePage.jsx             # AI proposals & review center
│   │   ├── HistoryPage.jsx            # Audit logs & 1-click undo history
│   │   ├── SafetyPage.jsx             # Safety guardrails & threshold settings
│   │   ├── SettingsPage.jsx           # Account management & 1-click mailbox disconnect
│   │   ├── RepliesPage.jsx            # Reply Radar prioritized drafts
│   │   └── AnalyticsPage.jsx          # Weekly inbox health report
│   │
│   ├── utils/                         # Reusable Utilities & Constants
│   │   ├── cn.js                      # clsx + tailwind-merge helper
│   │   ├── formatDate.js              # Relative date & timestamp formatter
│   │   └── constants.js               # Enums, navigation routes, risk colors
│   │
│   ├── constants/
│   │   └── permissions.js             # Single source for what InForge asks Google for and what it does
│   │
│   ├── App.jsx                        # Root Provider wrapper (Context Providers, Toast notifications)
│   ├── AppLayout.jsx                  # Authenticated Dashboard Shell (Sidebar + Header + <Outlet />)
│   ├── AppRoutes.jsx                  # Declarative client-side routing (Public & Protected zones)
│   ├── index.css                      # Tailwind v4 4-layer architecture & locked "The Forge" tokens
│   └── main.jsx                       # Vite root mount
│
├── package.json
├── vercel.json                        # Vercel SPA routing and deep-link rewrite configuration
└── vite.config.js
```

---

## 2. Server Architecture (`server/`)

An Express 5 ESM (`"type": "module"`) backend with Prisma ORM (Neon PostgreSQL adapter), Google OAuth 2.0 with AES-256 encrypted refresh tokens, BullMQ asynchronous queues, and Gemini AI integration.

```
server/
├── prisma/                            # Prisma Database Layer
│   ├── schema.prisma                  # 10-model consolidated PostgreSQL schema
│   └── migrations/                    # SQL migration history
├── prisma.config.ts                   # Prisma 7 configuration (with DIRECT_URL)
│
├── src/                               # Backend Source Code
│   ├── app.js                         # Express app instance, middleware chain, route mounting
│   │
│   ├── config/                        # Core Configuration & Clients
│   │   ├── env.js                     # Zod-validated environment variables
│   │   └── redis.js                   # Redis connection client with auto-reconnect (Part 3)
│   │
│   ├── lib/                           # Shared Libraries & Database Clients
│   │   └── prisma.js                  # Shared Prisma client instance (Neon adapter)
│   │
│   ├── controllers/                   # Request & Response Handlers
│   │   ├── auth.controller.js         # OAuth redirect, callback, /api/me, session logout
│   │   ├── accounts.controller.js     # Connected Google accounts listing & disconnect
│   │   ├── sync.controller.js         # Trigger delta sync, poll sync progress
│   │   ├── emails.controller.js       # Paginated, filterable email query endpoint
│   │   ├── recommendations.controller.js # List proposals, atomic approve & reject (Part 2)
│   │   ├── safety.controller.js       # Safety policies & confidence threshold config (Part 2)
│   │   ├── audit.controller.js        # Audit trail retrieval & 1-click Undo rollback (Part 2)
│   │   ├── webhook.controller.js      # Google Cloud Pub/Sub push notification receiver (Part 3)
│   │   ├── unsubscribe.controller.js  # Confirmed newsletter unsubscribe flow (Part 3)
│   │   ├── replies.controller.js      # Reply Radar threads & draft creation (Part 4)
│   │   ├── senders.controller.js      # Sender memory listing & reputation overrides (Part 4)
│   │   └── analytics.controller.js    # Weekly health metrics aggregation (Part 4)
│   │
│   ├── routes/                        # Express API Sub-Routers (Directly mounted in app.js)
│   │   ├── auth.routes.js             # /api/auth/*
│   │   ├── accounts.routes.js         # /api/accounts/*
│   │   ├── sync.routes.js             # /api/sync/*
│   │   ├── emails.routes.js           # /api/emails/*
│   │   ├── recommendations.routes.js  # /api/recommendations/*
│   │   ├── safety.routes.js           # /api/safety/*
│   │   ├── audit.routes.js            # /api/audit/*
│   │   ├── webhook.routes.js          # /api/webhooks/*
│   │   ├── unsubscribe.routes.js      # /api/unsubscribe/* (Part 3)
│   │   ├── replies.routes.js          # /api/replies/*
│   │   ├── senders.routes.js          # /api/senders/* (Part 4)
│   │   └── analytics.routes.js        # /api/analytics/*
│   │
│   ├── services/                      # Core Business & Engine Logic
│   │   ├── crypto.service.js          # AES-256-GCM token encryption & decryption
│   │   ├── googleOAuth.service.js     # Google OAuth client, code-for-token exchange, refresh
│   │   ├── gmail.service.js           # Gmail API wrappers (batch header fetching, labels, trash)
│   │   ├── sync.service.js            # Delta sync engine & historyId cursor tracking
│   │   ├── classifier.service.js      # Tier-1 deterministic regex & header rules
│   │   ├── gemini.service.js          # Tier-2 Gemini 3.5 Flash Lite + 3.1 fallback (Part 2)
│   │   ├── safetyEngine.service.js    # Pure-function safety evaluator & guardrails (Part 2)
│   │   ├── actions.service.js         # Allowlisted mutation execution & AuditLog snapshots (Part 2)
│   │   ├── audit.service.js           # Immutable mutation audit logging & snapshot store (Part 2)
│   │   ├── trustScore.service.js      # Bounded EMA sender trust memory (Part 4)
│   │   ├── replyRadar.service.js      # Reply Radar urgency detection & draft builder (Part 4)
│   │   └── analytics.service.js       # Weekly inbox metric calculation & trends (Part 4)
│   │
│   ├── queues/                        # BullMQ Queue Definitions (Parts 3 & 4)
│   │   ├── sync.queue.js              # Background email sync job queue
│   │   ├── classify.queue.js          # AI classification queue
│   │   ├── action.queue.js            # Gmail mutation execution queue
│   │   ├── unsubscribe.queue.js       # Dedicated unsubscribe job queue
│   │   ├── reply.queue.js             # Reply Radar draft generation queue (Part 4)
│   │   └── analytics.queue.js         # Weekly analytics aggregation queue (Part 4)
│   │
│   ├── workers/                       # BullMQ Background Processors (Parts 3 & 4)
│   │   ├── sync.worker.js             # Delta fetch & upsert processor
│   │   ├── classify.worker.js         # Async AI classifier worker
│   │   ├── action.worker.js           # Approved Gmail mutation worker
│   │   ├── unsubscribe.worker.js      # Unsubscribe execution worker
│   │   ├── maintenance.worker.js      # 7-day Gmail watch renewal & draft cleanup cron
│   │   ├── reply.worker.js            # Gemini AI draft generator worker (Part 4)
│   │   └── analytics.worker.js        # Weekly inbox metric aggregator worker (Part 4)
│   │
│   ├── middlewares/                   # Request Interceptors
│   │   ├── auth.middleware.js         # JWT session verification & req.user attachment
│   │   ├── validate.middleware.js     # Zod payload & query param validation
│   │   ├── rateLimit.middleware.js    # Tiered route rate limiters (auth, sync, draft generate/save, webhook, general)
│   │   ├── originCheck.middleware.js  # Rejects cross-site writes (foreign/null Origin, Sec-Fetch-Site: cross-site); webhooks exempt
│   │   └── errorHandler.middleware.js # Centralized error handler { success: false, errors: [] }
│   │
│   ├── validators/                    # Zod Request Schemas
│   │   ├── auth.schema.js
│   │   ├── emails.schema.js
│   │   ├── safety.schema.js
│   │   ├── replies.schema.js          # Reply Radar draft generation schemas (Part 4)
│   │   └── senders.schema.js          # Sender reputation override schemas (Part 4)
│   │
│   └── utils/                         # Shared Utilities
│       ├── response.js                # Unified response formatter { success, message, data }
│       ├── logger.js                  # Sanitized logger (masks tokens, credentials & PII)
│       ├── circuitBreaker.js          # 3-state Redis circuit breaker & fail-fast fallback (Part 3)
│       ├── mime.js                    # RFC 5322 MIME builder for drafts & mailto (Parts 3 & 4)
│       ├── text.js                    # decodeHtmlEntities: single-pass decoder for Gmail's HTML-escaped snippets
│       └── constants.js               # Category enums, risk levels, action types
│
├── scripts/                           # One-off operational scripts (not part of the running server)
│   ├── repair-live-data.mjs           # Dry-run-first repair of stored mail (labels, entities, protected re-check); never deletes on a failed fetch
│   └── reingest-missing.mjs           # Re-imports recent Gmail messages missing locally and classifies them
│
├── .env                               # Server environment variables (GITIGNORED)
├── .env.example                       # Environment template for reference
├── package.json
└── server.js                          # Root bootstrapper (port 3000 listener & graceful shutdown)
```

---

## 3. Test Harness & Scripts Architecture (`scripts/`)

A centralized, phase-by-phase test and verification suite ensuring future-proof regression testing and automated validation against the live Neon PostgreSQL database without polluting production code.

```
scripts/
├── run-tests.js                       # Master automated test runner (supports --phase=1, --test=1.x)
├── package.json                       # ESM declaration for scripts execution
└── tests/
    ├── helpers/                       # Shared Test Fixtures & Utilities
    │   ├── db-fixtures.js             # Ephemeral Neon DB users, accounts, automatic cleanup
    │   ├── mock-gmail.js              # Mock Gmail client, MIME fixtures, rate-limit handlers
    │   └── http-client.js             # Ephemeral Express server runner & cookie injector
    │
    ├── phase1/                        # Phase 1: Foundation, Auth & Sync Engine
    │   ├── test-1.3-crypto.js         # AES-256-GCM authenticated encryption & tamper checks
    │   ├── test-1.4-auth.js           # OAuth 2.0 scopes, JWT session cookies, policy seeding
    │   ├── test-1.5-gmail.js          # Gmail API service, silent token refresh, backoff retries
    │   ├── test-1.6-sync.js           # Concurrency locks, delta sync, cursor recovery
    │   ├── test-1.7-classifier.js     # Tier-1 regex/header rules, safety precedence, DB tags
    │   ├── test-1.8-emails.js         # Filterable queries, pagination, on-demand body proxy
    │   ├── test-1.9-theme.js          # 4-layer Tailwind v4 styles, theme context, zero-FOUC
    │   ├── test-1.10-shell.js         # Authenticated shell, responsive breakpoints, route guard
    │   ├── test-1.11-inbox.js         # CSS Grid reflow, category filter chips, ARIA table semantics
    │   ├── test-1.12-drawer.js        # Adaptive slide-over drawer, live sync trigger, body viewer
    │   ├── test-1.13-public.js        # Public marketing zone, comparison table, login entry
    │   └── test-1.14-states.js        # First-sync progress, reconnect banner, OAuth cancel retry
    │
├── phase2/                        # Phase 2: Gemini AI Triage, Safety Engine, Audit Logs
    ├── phase3/                        # Phase 3: BullMQ Workers, Real-Time Pub/Sub, Unsubscribe
    └── phase4/                        # Phase 4: Reply Radar, Trust Score & Health Analytics
        ├── test-4.1 ... 4.4           # Schema, Reply Radar engine, trust scoring, analytics
        ├── test-4.4h-hardening.js     # Real queues, real workers, live DB integrity
        ├── test-4.4v-audit-fixes.js   # Live-audit fixes (labels, ingest filter, approve, API hardening)
        ├── test-4.4c-client-audit.js  # Client guarantees (no sparkles, 12px text, honest copy, CSP hash)
        ├── test-4.5-reply-ui.js       # Reply Radar studio and draft composer UI
        ├── test-4.6-analytics-ui.js   # Analytics dashboard and sender memory UI
        ├── test-4.7-hardening-chaos.js# Origin check, rate limits, zero-persistence audit, chaos
        └── test-4.8-launch-verify.js  # Registry integrity, docs match reality, workers, health probe
```

---

## 4. Root Documentation Architecture

The Single Source of Truth (SSOT) hierarchy governing product vision, engineering invariants, execution plans, and technical interview mastery.

```
InForge/ (Root Documentation)
├── AGENTS.md                          # Workspace standards & AI operating rules (SSOT Matrix)
├── PRD.md                             # Product Requirements Document (Personas, high-level vision)
├── REQUIREMENTS.md                    # System Requirements Specification (Invariants, boundaries)
├── Plan.md                            # Comprehensive 4-part roadmap & progress tracker
├── INTERVIEW_PREP.md                  # MAANG-grade technical interview guide & system design master
├── DEVLOG.md                          # Append-only engineering log & Architecture Decision Records (ADRs)
├── FOLDER_STRUCTURE.md                # Canonical directory & file structure map
├── README.md                          # Project overview, quickstart & visual identity guide
└── phases/                            # Active phase execution specifications
    ├── PHASE1.md                      # Phase 1: Foundation, Auth & Sync Engine (Authoritative)
    ├── PHASE2.md                      # Phase 2: AI Intelligence & Safety Engine (Authoritative)
    ├── PHASE3.md                      # Phase 3: Async at Scale — Queues & Real-Time (Authoritative)
    └── PHASE4.md                      # Phase 4: Advanced Intelligence & Launch (Authoritative)
```





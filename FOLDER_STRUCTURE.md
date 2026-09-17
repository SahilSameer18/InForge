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
│   │   ├── auth.api.js                # /api/me, /api/accounts, /api/auth/logout
│   │   ├── emails.api.js              # /api/emails (listing, filters), manual sync trigger
│   │   ├── proposals.api.js           # /api/recommendations (approve, reject, bulk batch)
│   │   ├── actions.api.js             # /api/actions, /api/actions/:id/undo (Audit log & rollback)
│   │   ├── safety.api.js              # /api/rules (policies, category protection, confidence gate)
│   │   ├── replies.api.js             # /api/replies, /api/replies/:id/draft (Reply Radar)
│   │   └── analytics.api.js           # /api/analytics/weekly (Inbox health report)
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
│   │   │   ├── Sidebar.jsx            # Desktop collapsible navigation sidebar
│   │   │   ├── Header.jsx             # App bar with user avatar, sync status & account switcher
│   │   │   ├── MobileNav.jsx          # Mobile bottom navigation bar (responsive mobile-first)
│   │   │   └── SyncIndicator.jsx      # Live background sync indicator with pulse status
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
│   │   │   └── DraftEditorModal.jsx   # Gemini draft preview, edit, & push to Gmail
│   │   │
│   │   └── analytics/                 # Inbox Health Dashboard (Part 4)
│   │       ├── VolumeChart.jsx        # Email volume & classification breakdown chart
│   │       ├── CategoryBreakdown.jsx  # Signal vs Noise ratio visualization
│   │       └── MetricStatCard.jsx     # High-impact stat metric cards
│   │
│   ├── context/                       # Global React Context State
│   │   ├── AuthContext.jsx            # User session, profile & connected accounts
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
│   │   ├── InboxPage.jsx              # Main categorized mailbox view
│   │   ├── TriagePage.jsx             # AI proposals & review center
│   │   ├── HistoryPage.jsx            # Audit logs & 1-click undo history
│   │   ├── SafetyPage.jsx             # Safety guardrails & threshold settings
│   │   ├── RepliesPage.jsx            # Reply Radar prioritized drafts
│   │   └── AnalyticsPage.jsx          # Weekly inbox health report
│   │
│   ├── utils/                         # Reusable Utilities & Constants
│   │   ├── cn.js                      # clsx + tailwind-merge helper
│   │   ├── formatDate.js              # Relative date & timestamp formatter
│   │   └── constants.js               # Enums, navigation routes, risk colors
│   │
│   ├── App.jsx                        # Root Provider wrapper (Context Providers, Toast notifications)
│   ├── AppLayout.jsx                  # Authenticated Dashboard Shell (Sidebar + Header + <Outlet />)
│   ├── AppRoutes.jsx                  # Declarative client-side routing (Public & Protected routes)
│   ├── index.css                      # Tailwind v4 import (@import "tailwindcss";) & animation tokens
│   └── main.jsx                       # Vite root mount
│
├── package.json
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
│   │   ├── proposals.controller.js    # List recommendations, approve/reject (Part 2)
│   │   ├── actions.controller.js      # Mutation history & 1-click Undo rollback (Part 2)
│   │   ├── safety.controller.js       # Safety policies & confidence threshold config (Part 2)
│   │   ├── webhook.controller.js      # Google Cloud Pub/Sub push notification receiver (Part 3)
│   │   ├── unsubscribe.controller.js  # Confirmed newsletter unsubscribe flow (Part 3)
│   │   ├── replies.controller.js      # Reply Radar threads & draft creation (Part 4)
│   │   └── analytics.controller.js    # Weekly health metrics aggregation (Part 4)
│   │
│   ├── routes/                        # Express API Routers
│   │   ├── index.js                   # Master router mounting all sub-routes under /api
│   │   ├── auth.routes.js             # /api/auth/*
│   │   ├── accounts.routes.js         # /api/accounts/*
│   │   ├── sync.routes.js             # /api/sync/*
│   │   ├── emails.routes.js           # /api/emails/*
│   │   ├── proposals.routes.js        # /api/recommendations/*
│   │   ├── actions.routes.js          # /api/actions/*
│   │   ├── safety.routes.js           # /api/rules/*
│   │   ├── webhook.routes.js          # /api/webhooks/*
│   │   ├── unsubscribe.routes.js      # /api/unsubscribe/* (Part 3)
│   │   ├── replies.routes.js          # /api/replies/*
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
│   │   ├── trustScore.service.js      # Bounded EMA sender trust memory (Part 4)
│   │   ├── replyRadar.service.js      # Reply Radar urgency detection & draft builder (Part 4)
│   │   └── analytics.service.js       # Weekly inbox metric calculation & trends (Part 4)
│   │
│   ├── queues/                        # BullMQ Queue Definitions (Part 3)
│   │   ├── sync.queue.js              # Background email sync job queue
│   │   ├── classify.queue.js          # AI classification queue
│   │   ├── action.queue.js            # Gmail mutation execution queue
│   │   └── unsubscribe.queue.js       # Dedicated unsubscribe job queue
│   │
│   ├── workers/                       # BullMQ Background Processors (Part 3)
│   │   ├── sync.worker.js             # Delta fetch & upsert processor
│   │   ├── classify.worker.js         # Async AI classifier worker
│   │   ├── action.worker.js           # Approved Gmail mutation worker
│   │   ├── unsubscribe.worker.js      # Unsubscribe execution worker
│   │   └── maintenance.worker.js      # 7-day Gmail watch renewal cron
│   │
│   ├── middlewares/                   # Request Interceptors
│   │   ├── auth.middleware.js         # JWT session verification & req.user attachment
│   │   ├── validate.middleware.js     # Zod payload & query param validation
│   │   ├── rateLimiter.middleware.js  # Tiered route rate limiters
│   │   └── errorHandler.middleware.js # Centralized error handler { success: false, errors: [] }
│   │
│   ├── validators/                    # Zod Request Schemas
│   │   ├── auth.schema.js
│   │   ├── emails.schema.js
│   │   └── safety.schema.js
│   │
│   └── utils/                         # Shared Utilities
│       ├── response.js                # Unified response formatter { success, message, data }
│       ├── logger.js                  # Sanitized logger (masks tokens, credentials & PII)
│       └── constants.js               # Category enums, risk levels, action types
│
├── .env                               # Server environment variables (GITIGNORED)
├── .env.example                       # Environment template for reference
├── package.json
└── server.js                          # Root bootstrapper (port 3000 listener & graceful shutdown)
```



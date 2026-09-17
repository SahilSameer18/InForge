# InForge — Phase 1: Foundation, Engine & Mailbox Architecture Plan

This document outlines the detailed technical specifications, design philosophies, subtle animation standards, responsive engineering rules, and the granular **12-Subphase Execution Plan** for **Phase 1** of **InForge**.

---

## 1. Core Principles & User Directives

1. **Zero Premature Code**: Every step is planned, vetted, and executed incrementally.
2. **Subtle, Zero-Lag 60 FPS Micro-Interactions**:
   - Built specifically to never drop frames or stutter on low-end budget smartphones or older laptops.
   - Strictly GPU-composite properties only (`opacity` and `transform`).
3. **The Forge Visual Identity (Anti-Cliché)**:
   - Replaces ubiquitous generic slate/sky starter kits with a bespoke "Tempered Steel & Ember" aesthetic.
   - Heat signals active items requiring user decision; cool tones signal automated or protected items.
   - Committed, distinctive typography (Fraunces + Hanken Grotesk + IBM Plex Mono)—no toy runtime font switchers.
4. **Universal Responsiveness Across Every Device**:
   - **MANDATORY**: The entire web app, every layout, page, component, drawer, modal, and filter must be 100% responsive across phone (375px), tablet (768px), desktop (1024px/1440px), and ultra-wide viewports.
   - **Zero Horizontal Overflow**: No horizontal scrollbars on the page level on small screens.
   - **Mobile Touch Ergonomics**: Minimum 44×44px touch targets on all mobile interactive elements.
   - **Notch & Safe Area Aware**: Full iOS safe area support (`env(safe-area-inset-bottom)`).
   - **Container-Query Driven**: Main content area reflows based on available container width (`@container`), not raw viewport width, gracefully handling sidebar collapses.
5. **Strict Unified API & Error Contracts**:
   - Success: `{ "success": true, "message": "...", "data": { ... } }`
   - Failure: `{ "success": false, "message": "...", "errors": [ ... ] }`
   - Never expose internal database IDs, raw stack traces, or credentials in public responses.
6. **Zero-Persistence Email Body Architecture**:
   - Email bodies are never saved to the database; they are proxied live on demand via `GET /api/emails/:id/body` strictly when a user opens a message in the drawer.

---

## 2. Low-End Device Performance & Subtle Animation Standard

### 2.1 The 60 FPS Rule (Why Typical Web Animations Cause Lag)
On budget devices (e.g., entry-level Android devices or older dual-core laptops), JavaScript-driven animation runtimes (such as heavy physics engines or Lottie JSON players) monopolize the main browser thread. Animating CSS properties that trigger **Layout Reflow** or **Paint** (such as `height`, `width`, `top`, `margin`, `box-shadow`, or `filter: blur`) forces the CPU to recalculate geometry on every single frame, causing severe frame drops and jank.

### 2.2 InForge Animation Rules (Strictly Enforced)
| Rule | Implementation | Rationale |
| :--- | :--- | :--- |
| **GPU Compositing Only** | Only animate `opacity` and `transform: translate3d(x, y, 0)` / `scale()` | Handled directly by GPU compositing layer without recalculating DOM layout. |
| **Micro-Durations** | Fades: `150ms ease-out`<br>Drawers/Modals: `200ms cubic-bezier(0.16, 1, 0.3, 1)` | Transitions feel instant, crisp, and responsive rather than sluggish or intrusive. |
| **Zero Layout Shifts** | Fixed-dimension skeleton loaders with a gentle CSS opacity pulse (`@keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } }`) | Eliminates Cumulative Layout Shift (CLS) and avoids heavy shimmering gradients. |
| **No Heavy Libraries** | Pure CSS transitions / Tailwind utility classes (`transition-all` is prohibited; use specific `transition-opacity` or `transition-transform`) | Saves 40–80 KB in bundle size and eliminates JS runtime execution overhead. |
| **Smooth Scrolling** | Native CSS `scroll-behavior: smooth` with passive wheel/touch event listeners | Zero CPU jank during inbox scrolling. |
| **Accessibility & Low Power** | `@media (prefers-reduced-motion: reduce) { * { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; } }` | Automatically disables transitions on battery-saver mode or user preference. |

---

## 3. UI/UX & Design System Architecture

### 3.1 Dual Theme Palette — "The Forge" (Semantic Tokens)

InForge's visual identity is tempered metal and instrument precision: heat signals what needs user decision, while cool tones signal what has already been protected or automated.

> [!NOTE]
> **Single Source of Truth**: To prevent token drift across documentation, all canonical `:root` and `[data-theme="dark"]` CSS variable definitions are maintained strictly in **Section 3.3** (`client/src/index.css`).

#### State Mapping (Functional Tokens over Cliché Success/Warning/Danger)
| Token | Product State | System Meaning |
| :--- | :--- | :--- |
| `--ember` | **Needs Approval** | `ActionProposal.status = PROPOSED` (Active review needed) |
| `--steel` | **Protected / Auto-Handled** | `isProtected = true` or `ALLOW_AUTO` |
| `--rust` | **Denied** | Safety Engine hard policy `DENY` |
| `--brass` | **Trust Signal** | High `SenderProfile.trustScore` indicator |

---

### 3.2 Committed Typography System (No Runtime Switcher)

A serious email safety and automation tool requires a confident, permanent brand identity rather than a gimmicky font switcher:

1. **`Fraunces`** (`--font-display`): Expressive, variable-weight slab-serif with high optical size for headlines. Signals "forged, solid, authoritative."
2. **`Hanken Grotesk`** (`--font-body`): Clean, contemporary, highly legible grotesque sans-serif for UI labels, table rows, and body text.
3. **`IBM Plex Mono`** (`--font-mono`): Crisp monospace typeface reserved exclusively for real data: timestamps, message IDs, and trust scores.

---

### 3.3 Tailwind v4 4-Layer `index.css` Design Architecture

> [!NOTE]
> **Single-File Compilation Order**: In `client/src/index.css`, the raw tokens from **Section 3.1** (`:root` and `[data-theme="dark"]`) MUST precede the `@theme` block. Tailwind v4 parses CSS sequentially; tokens must be defined before `@theme` maps them via `var(...)`.

```css
@import "tailwindcss";

/* -------------------------------------------------------------
 * SECTION 1: RAW CSS VARIABLES (:root & [data-theme="dark"])
 * (Direct drop-in from Section 3.1 above)
 * ------------------------------------------------------------- */
:root {
  --bg-primary: #F7F5F0;
  --bg-secondary: #EFECE4;
  --bg-tertiary: #E5E1D6;
  --border-subtle: #DDD8CB;
  --border-strong: #BDB6A4;
  --text-primary: #1C1917;
  --text-secondary: #57534E;
  --text-muted: #8C857B;

  --ember: #D9481E;
  --ember-hover: #C03E18;
  --ember-subtle: rgba(217, 72, 30, 0.10);

  --steel: #3D6B8C;
  --steel-subtle: rgba(61, 107, 140, 0.10);

  --brass: #8A6E2D;
  --rust: #9E3024;
}

[data-theme="dark"] {
  --bg-primary: #0F0E0C;
  --bg-secondary: #171512;
  --bg-tertiary: #211E1A;
  --border-subtle: #2A2620;
  --border-strong: #3D3830;
  --text-primary: #F0EDE6;
  --text-secondary: #9C9488;
  --text-muted: #615B52;

  --ember: #FF6B3D;
  --ember-hover: #FF8659;
  --ember-subtle: rgba(255, 107, 61, 0.14);

  --steel: #6E93B0;
  --steel-subtle: rgba(110, 147, 176, 0.14);

  --brass: #C9AD74;
  --rust: #C0574A;
}

/* -------------------------------------------------------------
 * LAYER 1: THEME TOKENS
 * ------------------------------------------------------------- */
@theme {
  --color-bg-primary: var(--bg-primary);
  --color-bg-secondary: var(--bg-secondary);
  --color-bg-tertiary: var(--bg-tertiary);
  --color-border-subtle: var(--border-subtle);
  --color-border-strong: var(--border-strong);
  --color-text-primary: var(--text-primary);
  --color-text-secondary: var(--text-secondary);
  --color-text-muted: var(--text-muted);

  --color-ember: var(--ember);
  --color-ember-hover: var(--ember-hover);
  --color-ember-subtle: var(--ember-subtle);
  --color-steel: var(--steel);
  --color-steel-subtle: var(--steel-subtle);
  --color-brass: var(--brass);
  --color-rust: var(--rust);

  --font-display: 'Fraunces', serif;
  --font-body: 'Hanken Grotesk', sans-serif;
  --font-mono: 'IBM Plex Mono', monospace;

  --radius-sm: 3px;
  --radius-md: 6px;
  --radius-full: 999px;

  --text-display: clamp(1.5rem, 1.2rem + 1.5vw, 2.25rem);
  --text-heading: clamp(1.125rem, 1rem + 0.6vw, 1.375rem);
  --text-body: 0.9375rem;
  --text-caption: 0.8125rem;

  --breakpoint-nav: 768px;
  --breakpoint-table: 900px;
  --breakpoint-wide: 1280px;

  --ease-fade: 150ms ease-out;
  --ease-drawer: 200ms cubic-bezier(0.16, 1, 0.3, 1);
}

/* -------------------------------------------------------------
 * LAYER 2: BASE RESETS & FLUID TYPE APPLICATION
 * ------------------------------------------------------------- */
@layer base {
  *:focus-visible {
    outline: 2px solid var(--ember);
    outline-offset: 2px;
  }
  ::selection {
    background: var(--ember-subtle);
  }
  * {
    scrollbar-width: thin;
    scrollbar-color: var(--border-strong) transparent;
  }
  body {
    font-family: var(--font-body);
    font-size: var(--text-body);
    background-color: var(--bg-primary);
    color: var(--text-primary);
    -webkit-tap-highlight-color: transparent;
  }
  h1 {
    font-family: var(--font-display);
    font-size: var(--text-display);
    line-height: 1.15;
    letter-spacing: -0.02em;
  }
  h2 {
    font-family: var(--font-display);
    font-size: var(--text-heading);
    line-height: 1.25;
    letter-spacing: -0.01em;
  }
  h3, h4, h5, h6 {
    font-family: var(--font-body);
    font-weight: 600;
    line-height: 1.35;
    color: var(--text-primary);
  }
  h3 { font-size: 1.0625rem; }
  h4 { font-size: var(--text-body); }
  h5, h6 { font-size: var(--text-caption); }
  small, .caption {
    font-size: var(--text-caption);
  }
  @media (prefers-reduced-motion: reduce) {
    * {
      transition-duration: 0.01ms !important;
      animation-duration: 0.01ms !important;
    }
  }
}

/* -------------------------------------------------------------
 * LAYER 3: COMPONENT DESIGN SYSTEM & MOTION TOKENS
 * ------------------------------------------------------------- */
@layer components {
  .btn-primary {
    @apply rounded-[var(--radius-sm)] px-4 py-2 font-medium
           active:scale-[0.98];
    transition: background-color var(--ease-fade), transform var(--ease-fade);
    background: var(--ember);
    color: white;
  }
  .btn-primary:hover {
    background: var(--ember-hover);
  }

  .status-dot {
    @apply inline-block h-2 w-2 rounded-full;
  }
  .status-dot--pending { background: var(--ember); }
  .status-dot--safe { background: var(--steel); }
  .status-dot--denied { background: var(--rust); }

  .row-hairline {
    @apply border-b cursor-pointer;
    border-color: var(--border-subtle);
    transition: background-color var(--ease-fade), border-color var(--ease-fade);
  }
  .row-hairline:hover {
    background: var(--bg-secondary);
  }

  .panel {
    @apply rounded-[var(--radius-md)] border;
    background: var(--bg-primary);
    border-color: var(--border-subtle);
  }

  .drawer-panel {
    transition: transform var(--ease-drawer);
  }

  .skeleton-pulse {
    @apply animate-pulse rounded-[var(--radius-sm)];
    background: var(--bg-tertiary);
  }

  .stamp-press {
    animation: stamp 200ms cubic-bezier(0.34, 1.56, 0.64, 1);
  }
  @keyframes stamp {
    0% { transform: scale(1); }
    40% { transform: scale(0.94); }
    100% { transform: scale(1); }
  }
}

/* LAYER 4: UTILITIES */
@layer utilities {
  .safe-bottom {
    padding-bottom: env(safe-area-inset-bottom);
  }
}
```

---

### 3.4 Responsive Engineering Standard: Mobile-First Architecture

1. **CSS Grid Row Reflow (No Fragile HTML `<table>`)**:
   An HTML `<table>` overflows horizontally or forces awkward scroll containers. Instead, `EmailRow` is implemented using CSS Grid:
   - **Desktop ($\ge$900px)**: 4-column single row: `[Sender (220px)] [Subject + Snippet (1fr)] [Category (130px)] [Date (110px)]`.
   - **Mobile (<900px)**: Reflows into a compact, single-column stacked card:
     ```
     [Sender Name ──────────────────────── Date]
     [Subject Line (bold, high legibility)]
     [Snippet (truncated)]
     [Category Badge ── Shield]
     ```
2. **Container Queries (`@container`) for Sidebar Independence**:
   - The desktop sidebar collapses from 240px to 64px independently of browser window width.
   - The main content area is wrapped in `@container`. The email list responds to the **container width** rather than the viewport width, ensuring seamless layout shifts regardless of sidebar state.
3. **Adaptive Email Detail Drawer**:
   - **Desktop ($\ge$1280px)**: Side-panel sliding in from the right (480px width) with dimmed backdrop.
   - **Mobile (<1280px)**: Full-screen bottom sheet sliding up (`transform: translate3d(0, 0, 0)`), honoring top and bottom notch safe areas.
4. **Mobile Touch & Navigation Ergonomics**:
   - Every interactive element (buttons, tabs, row targets, icons) has a minimum touch target of **44×44px**.
   - Category filter pills on mobile use horizontal scroll with `scroll-snap-type: x mandatory` rather than wrapping onto awkward second lines.
   - A single, shared `NAV_ITEMS` array in `client/src/utils/constants.js` supplies both `Sidebar.jsx` and `MobileNav.jsx`, preventing navigation drift.

---

## 4. Phase 1: The 12 Subphases Execution Plan

```mermaid
flowchart TD
    SP1[Subphase 1.1: Database Foundation & Schema] --> SP2[Subphase 1.2: Server Core & Error Handler]
    SP2 --> SP3[Subphase 1.3: AES-256-GCM Crypto Vault]
    SP3 --> SP4[Subphase 1.4: Google OAuth 2.0 & Session]
    SP4 --> SP5[Subphase 1.5: Gmail API Client & Auto-Refresh]
    SP5 --> SP6[Subphase 1.6: Gmail Delta Sync Engine]
    SP6 --> SP7[Subphase 1.7: Tier-1 Deterministic Classifier]
    SP7 --> SP8[Subphase 1.8: Emails API Endpoints & Body Proxy]
    SP8 --> SP9[Subphase 1.9: Client The Forge & 4-Layer index.css]
    SP9 --> SP10[Subphase 1.10: Client Auth Context & Responsive Shell]
    SP10 --> SP11[Subphase 1.11: Responsive Grid Rows & Dual Skeletons]
    SP11 --> SP12[Subphase 1.12: Adaptive Drawer, Live Sync & E2E Test]
```

---

### Subphase 1.1: Database Foundation & Prisma Schema Architecture [COMPLETED ✅]
- **Objective**: Establish the persistent data layer on Neon PostgreSQL with 10 production-ready models, compound indexes, and foreign key relations.
- **Canonical Schema Models**: `User`, `EmailAccount`, `EmailRecord`, `SyncState`, `EmailClassification`, `SafetyPolicy`, `ActionProposal`, `AuditLog`, `UnsubscribeRequest`, `SenderProfile`, `InboxHealthReport`.
- **Compound Indexes**: `@@index([accountId, receivedAt(sort: Desc)])`, `@@index([accountId, category])`, `@@index([accountId, senderDomain])`.
- **Status**: Live migration `20260916185713_init` applied to Neon PostgreSQL.

---

### Subphase 1.2: Server Core, Environment Validation & Centralized Error Handler [COMPLETED ✅]
- **Objective**: Build the Express 5 server bootstrapper, robust Zod environment validation, and centralized error handler enforcing unified API contracts.
- **Deliverables**: `env.js`, `response.js`, `errorHandler.middleware.js`, `app.js`, `server.js` with port listener, healthcheck (`GET /api/health`), and graceful shutdown.
- **Status**: Verified with live in-memory HTTP integration tests.

---

### Subphase 1.3: AES-256-GCM Cryptographic Token Vault [COMPLETED ✅]
- **Objective**: Securely encrypt and decrypt OAuth refresh tokens and sensitive credentials using authenticated AES-256-GCM encryption.
- **Deliverables**: `server/src/services/crypto.service.js` with `encrypt()`, `decrypt()`, and `generateEncryptionKey()`.
- **Status**: Verified with 5/5 passing unit tests (round-trip, format, tampering detection, key validation).

---

### Subphase 1.4: Google OAuth 2.0 Flow & Session Management [COMPLETED ✅]
- **Objective**: Build end-to-end Google OAuth 2.0 authentication flow with offline refresh token acquisition and secure HTTP-only JWT sessions.
- **Security Scope Restriction (Least Privilege)**:
  - Phase 1 requests strictly full canonical URIs:
    - `https://www.googleapis.com/auth/gmail.readonly`
    - `https://www.googleapis.com/auth/userinfo.email`
    - `https://www.googleapis.com/auth/userinfo.profile`
  - Mutation scopes (`gmail.modify`, `gmail.labels`) are strictly deferred to Phase 2 once the Safety Engine exists.
- **V1 Session & Account Scoping Decision**:
  - The schema natively supports multi-account mailboxes (`User` $\rightarrow$ `EmailAccount[]`).
  - For V1 simplicity, `inforge_session` stores `{ userId, email, activeAccountId }`, where `activeAccountId` points to the primary active mailbox. Multi-account mailbox toggling and concurrent sync will be added in Phase 2/3.
- **Files Involved**:
  - `server/src/services/googleOAuth.service.js`
  - `server/src/middlewares/auth.middleware.js`
  - `server/src/controllers/auth.controller.js`
  - `server/src/routes/auth.routes.js`
  - `server/src/app.js` (direct sub-router mounting)
- **Key Deliverables**:
  - `GET /api/auth/google`: Generates consent URL with `access_type=offline` and `prompt=consent`.
  - `GET /api/auth/google/callback`: Exchanges authorization code, retrieves profile, encrypts tokens with AES-256-GCM, upserts `User` and `EmailAccount` in Neon, seeds 5 default `SafetyPolicy` rows (`FINANCIAL`, `SECURITY_ALERT`, `LEGAL`, `EMPLOYMENT`, `GOVERNMENT`) on new user creation, generates signed JWT session, sets secure HTTP-only cookie, and redirects to client.
  - `auth.middleware.js`: Reads and verifies JWT cookie, attaches authenticated `req.user` and `req.account`.
  - `GET /api/me`: Returns sanitized authenticated user profile and connected account statuses.
  - `POST /api/auth/logout`: Clears session cookie.
- **Verification**: Verified with 26/26 passing assertions covering canonical OAuth scopes, offline consent URL generation, unauthenticated/tampered JWT rejection, AES-256-GCM encrypted token storage, 5 default `SafetyPolicy` rows auto-seeding, and authenticated `/api/me` profile response with zero token leakage.

---

### Subphase 1.5: Gmail API Service & Silent Token Refresh Mechanism [COMPLETED ✅]
- **Objective**: Construct resilient Gmail API service wrappers with automatic, transparent token renewal when access tokens expire.
- **Files Involved**:
  - `server/src/services/gmail.service.js`
- **Key Deliverables**:
  - `getAuthenticatedClient(accountId)`: Retrieves encrypted tokens from database, decrypts refresh token via Crypto Vault, initializes Google OAuth2 client, and attaches `'tokens'` refresh event listener to automatically re-encrypt and persist fresh access tokens to PostgreSQL.
  - `fetchMessageBatch(client, messageIds)`: Batches Gmail message requests using `format: 'METADATA'` and header filtering (`Subject`, `From`, `To`, `Date`, `List-Unsubscribe`, `Precedence`) to conserve 90%+ network payload and API quota.
  - MIME-word decoder: Decodes RFC 2047 encoded-word headers (`=?UTF-8?B?...?=`).
  - Rate limiting & backoff: Handles Gmail HTTP 429 and 503 errors using exponential jitter backoff.
  - Revocation detection: Specifically detects `invalid_grant` errors $\rightarrow$ marks account `status: 'DISCONNECTED'`.
- **Verification**: Verified with 23/23 passing assertions: RFC 2047 MIME decoding (Base64 & QP), sender/domain extraction, exponential backoff on 429/503 with `Retry-After` parsing, silent token refresh listener auto-persisting fresh ciphertext to Neon DB, and instant account `DISCONNECTED` transition on `invalid_grant`.

---

### Subphase 1.6: Gmail Delta Sync Engine & History Cursor Architecture [COMPLETED ✅]
- **Objective**: Implement the high-performance delta sync engine capable of initial mailbox backfill and incremental updates via `historyId`.
- **Files Involved**:
  - `server/src/services/sync.service.js`
  - `server/src/controllers/sync.controller.js`
  - `server/src/routes/sync.routes.js`
  - `server/src/app.js`
- **Key Deliverables**:
  - **Initial Backfill**: Paginates recent messages (up to 250 messages / 30 days) via `users.messages.list`, fetches metadata in batches of 25, idempotently upserts into `EmailRecord`, and records initial `SyncState.lastHistoryId`.
  - **Incremental Sync**: Uses `users.history.list(startHistoryId)` to capture new arrivals (`messagesAdded`) and label changes (`labelsAdded`, `labelsRemoved`).
  - **Cursor Invalidation Recovery**: If `historyId` expires (>30 days / Gmail HTTP 404/410), automatically logs warning and falls back to clean reconciliation backfill without throwing an unhandled exception or crashing.
  - `POST /api/sync/manual`: Endpoint to trigger synchronization on demand.
  - `GET /api/sync/:accountId/status`: Polling endpoint returning current sync state (`IDLE`, `SYNCING`, `ERROR`) and last sync timestamp.
- **Verification**: Verified with 21/21 passing assertions: route auth protection, account ownership isolation (404), disconnected account rejection (403), concurrency locking (skips overlapping syncs), live Neon PostgreSQL idempotent upsert, label delta mutation, and history cursor advancement.

---

### Subphase 1.7: Tier-1 Deterministic Classifier Engine
- **Objective**: Build zero-cost, regex- and header-based deterministic classifier that categorizes 80%+ of inbox volume without burning AI quota.
- **Files Involved**:
  - `server/src/services/classifier.service.js`
- **Key Deliverables**:
  - **Newsletters / Bulk**: Detects `List-Unsubscribe` header, `Precedence: bulk` header, or ESP sender domains (`substack.com`, `mailchimp.com`, `medium.com`, `convertkit.com`).
  - **Receipts / Transactions**: Evaluates subject regex (`invoice`, `receipt`, `order confirmation`, `payment received`, `billing statement`) + transactional sender patterns (`stripe.com`, `paypal.com`, `amazon.com`).
  - **Protected / Sensitive**: Matches strict keywords (`tax`, `legal`, `court`, `bank statement`, `password reset`, `security alert`, `2fa`). Emails tagged as Protected are locked against destructive actions.
  - Auto-evaluates each email during sync ingestion and assigns `category` field (`NEWSLETTER`, `RECEIPT`, `PROTECTED`, `PERSONAL`, `UNCATEGORIZED`).
- **Verification**: Run classification test suite across sample header sets to verify 100% accuracy on deterministic cases.

---

### Subphase 1.8: Emails API Endpoints, Query Layer & Live Body Proxy
- **Objective**: Build high-performance, filterable, and paginated email query endpoints with Zod validation, plus on-demand email body proxy.
- **Files Involved**:
  - `server/src/validators/emails.schema.js`
  - `server/src/controllers/emails.controller.js`
  - `server/src/routes/emails.routes.js`
- **Key Deliverables**:
  - `GET /api/emails`: Cursor/offset paginated email listing filtered by account. Supports full-text search across sender and subject, and category filtering (`ALL`, `NEWSLETTER`, `RECEIPT`, `PROTECTED`, `UNCATEGORIZED`).
  - `GET /api/emails/:id`: Retrieves full metadata, headers, snippet, and classification tags for a specific message.
  - **`GET /api/emails/:id/body` (On-Demand Body Proxy)**:
    - Fetches `format: 'FULL'` live from Gmail API in memory.
    - Extracts sanitized HTML / plain text body.
    - Streams directly to client without persisting body content to PostgreSQL.
  - Optimized database queries ensuring `< 30ms` latency on Neon PostgreSQL.
- **Verification**: Query `/api/emails` with pagination and filters; fetch body via `/api/emails/:id/body` and verify body is rendered without being stored in the database.

---

### Subphase 1.9: Client Foundation, "The Forge" Palette & 4-Layer `index.css`
- **Objective**: Establish the client design system in Tailwind CSS v4 with semantic CSS variables, Fraunces + Hanken Grotesk typography, and the full 4-layer design architecture.
- **Files Involved**:
  - `client/src/index.css`
  - `client/src/context/ThemeContext.jsx`
  - `client/src/hooks/useTheme.js`
  - `client/index.html`
- **Key Deliverables**:
  - `index.css`: Implement complete 4-layer design architecture in a single file where `:root` / `[data-theme="dark"]` tokens are declared *first*, followed by `@theme`, `@layer base` (wiring `h1`/`h2` fluid type and body font), `@layer components` (wiring `--ease-fade` and `.drawer-panel`), and `@layer utilities`.
  - `index.html`: Preload Google Fonts for `Fraunces`, `Hanken Grotesk`, and `IBM Plex Mono` with `font-display: swap`.
  - `ThemeContext.jsx`: Manages Dark/Light mode, synchronizes with `localStorage`, and updates `document.documentElement[data-theme]` synchronously before mount to eliminate FOUC.
  - No runtime font switcher—committed, permanent brand typography.
- **Verification**: Inspect computed styles to verify all 4 CSS layers compile cleanly; test zero-FOUC theme switching in browser.

---

### Subphase 1.10: Client Authentication, Shared Navigation & Layout Shell
- **Objective**: Build the authenticated application shell with container query support, shared navigation constants, and global auth state.
- **Files Involved**:
  - `client/src/api/client.js`
  - `client/src/api/auth.api.js`
  - `client/src/utils/constants.js`
  - `client/src/context/AuthContext.jsx`
  - `client/src/hooks/useAuth.js`
  - `client/src/components/layout/Sidebar.jsx`
  - `client/src/components/layout/Header.jsx`
  - `client/src/components/layout/MobileNav.jsx`
  - `client/src/components/layout/SyncIndicator.jsx`
  - `client/src/AppLayout.jsx`
  - `client/src/AppRoutes.jsx`
  - `client/src/pages/LandingPage.jsx`
- **Key Deliverables**:
  - `constants.js`: Define single source of truth `NAV_ITEMS` array mapped by both `Sidebar.jsx` and `MobileNav.jsx`.
  - `AppLayout.jsx`: Wraps `<main>` in `@container` for container-query-driven child reflow.
  - `Header.jsx`: Collapses account switcher into avatar menu below `--breakpoint-nav`.
  - `MobileNav.jsx`: Fixed bottom bar with `safe-bottom` padding for notch areas and $\ge$44px touch targets.
  - `AuthContext.jsx`: Loads user profile via `/api/me`, manages loading states, and exposes `user`, `account`, and `logout()`.
- **Verification**: Test unauthenticated redirect, desktop sidebar collapse, mobile bottom nav visibility on small screens (375px), and container query reflow.

---

### Subphase 1.11: Responsive Grid Rows & Dual-Layout Skeleton Loaders (with ARIA Semantics)
- **Objective**: Implement the responsive email list using CSS Grid row reflow, full ARIA table accessibility semantics, and zero-layout-shift skeleton loaders.
- **Files Involved**:
  - `client/src/api/emails.api.js`
  - `client/src/hooks/useEmails.js`
  - `client/src/hooks/useDebounce.js`
  - `client/src/components/ui/Skeleton.jsx`
  - `client/src/components/ui/Badge.jsx`
  - `client/src/components/inbox/CategoryFilters.jsx`
  - `client/src/components/inbox/EmailList.jsx`
  - `client/src/components/inbox/EmailRow.jsx`
  - `client/src/pages/InboxPage.jsx`
- **Key Deliverables**:
  - `EmailList.jsx`:
    - Container rendered with semantic ARIA table role: `<div role="table" aria-label="Inbox Messages">`.
    - Includes responsive header row `<div role="row" className="grid-row-header">` with `<span role="columnheader">...</span>`.
  - `EmailRow.jsx`:
    - Rendered with `<div role="row" className="row-hairline">` and cells wrapped in `<span role="cell">...</span>` (strictly conforming to WAI-ARIA `table` $\rightarrow$ `row` $\rightarrow$ `cell` / `columnheader` spec without invalid `gridcell` mismatches).
    - Built with CSS Grid reflowing from 4-column row ($\ge$900px) to stacked card (<900px).
    - Consumes `.row-hairline` with `--ease-fade` transition.
  - `Skeleton.jsx`: Dual-shape pulsing skeleton matching exact dimensions of desktop rows and mobile stacked cards (0 CLS).
  - `CategoryFilters.jsx`: Horizontal scroll-snap on mobile viewports; maps semantic badges (`--steel` for protected, `--ember` for pending).
  - `useEmails.js`: Custom hook managing pagination, category filters, debounced search, and loading states.
- **Verification**: Inspect table reflow at 375px, 768px, 1024px, and 1440px viewports; verify screen reader navigation announcements, zero horizontal scroll, and zero layout shifts.

---

### Subphase 1.12: Adaptive Detail Drawer, Live Sync Trigger & End-to-End Verification
- **Objective**: Complete Phase 1 with an adaptive slide-over drawer, live body viewer, manual sync button, and full end-to-end operational verification.
- **Files Involved**:
  - `client/src/components/inbox/EmailDetailDrawer.jsx`
  - `client/src/context/SyncContext.jsx`
  - `client/src/hooks/useSync.js`
  - `client/src/components/ui/Button.jsx`
- **Key Deliverables**:
  - `EmailDetailDrawer.jsx`:
    - Desktop ($\ge$1280px): Right slide-over panel (480px width) with dimmed backdrop and transition using `var(--ease-drawer)`.
    - Mobile (<1280px): Full-screen bottom sheet with notch safe area padding and smooth slide-up animation.
    - Fetches full body on demand via `GET /api/emails/:id/body`.
  - `Button.jsx`: Consumes `.btn-primary` and `.stamp-press` micro-interactions from `index.css`.
  - `SyncContext.jsx`: Triggers `POST /api/sync/manual` and polls `/api/sync/status`.
  - Full End-to-End User Flow:
    1. User connects Google Account with `gmail.readonly`.
    2. Server executes initial backfill and Tier-1 deterministic classification.
    3. User browses responsive email grid on mobile or desktop.
    4. User filters by Newsletters, Receipts, or Protected.
    5. User clicks an email row $\rightarrow$ adaptive drawer opens with `var(--ease-drawer)` easing and fetches live body.
    6. User toggles Dark/Light theme cleanly with zero FOUC.
    7. User triggers manual sync and sees live sync status badge.
- **Verification**: Full walkthrough across 375px mobile and 1440px desktop screens; verify 60 FPS GPU animations, 0 CLS, and zero console errors.

---

## 5. Phase 1 Verification & Acceptance Checklist

- [x] **1.1**: Database schema deployed to Neon PostgreSQL with 0 migration errors (`EmailAccount`, `EmailRecord`, etc.).
- [x] **1.2**: Express 5 server running on port 3000 with Zod env validation and unified error handling.
- [x] **1.3**: AES-256-GCM crypto service passes round-trip encryption/decryption unit test.
- [ ] **1.4**: Google OAuth 2.0 flow successfully requests least-privilege `gmail.readonly` and stores encrypted tokens.
- [ ] **1.5**: Gmail API service transparently refreshes access tokens without user interruption.
- [ ] **1.6**: Delta sync engine successfully ingests emails, tracks `historyId`, and recovers from expired cursors.
- [ ] **1.7**: Tier-1 classifier correctly tags Newsletters, Receipts, and Protected items deterministically.
- [ ] **1.8**: `/api/emails` returns paginated results; `GET /api/emails/:id/body` proxies full email body live without DB persistence.
- [ ] **1.9**: Client boots with "The Forge" dual-theme tokens, Fraunces + Hanken Grotesk typography, and 4-layer `index.css`.
- [ ] **1.10**: Layout shell renders container-query-aware main area, collapsible desktop sidebar, and iOS safe-area mobile nav.
- [ ] **1.11**: Email grid rows reflow cleanly between desktop 4-col and mobile stacked cards with dual-layout zero-CLS skeletons.
- [ ] **1.12**: Email detail drawer adapts between desktop side-panel and mobile bottom-sheet; manual sync updates mailbox.
- [ ] **Cross-Device Responsiveness**: Zero horizontal overflow, $\ge$44px touch targets, and full layout integrity verified across 375px, 768px, 1024px, and 1440px viewports.
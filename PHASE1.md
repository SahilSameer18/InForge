# InForge — Phase 1: Foundation, Engine & Mailbox Architecture Plan

This document outlines the detailed technical specifications, design philosophies, subtle animation standards, and the granular **12-Subphase Execution Plan** for **Phase 1** of **InForge**.

---

## 1. Core Principles & User Directives

1. **Zero Premature Code**: Every step is planned, vetted, and executed incrementally.
2. **Subtle, Zero-Lag 60 FPS Micro-Interactions**:
   - Built specifically to never drop frames or stutter on low-end budget smartphones or older laptops.
   - Strictly GPU-composite properties only (`opacity` and `transform`).
3. **No Cliché Theme Impositions**:
   - Clean, professional, dual-mode (Light & Dark) color tokens using neutral, high-legibility slate/zinc foundations.
   - In-app interactive font preview for typography evaluation (Geist, Plus Jakarta Sans, Outfit).
4. **Mobile-First & Responsive**:
   - Desktop collapsible sidebar + Mobile bottom navigation bar.
   - Zero horizontal overflow on small screens.
5. **Strict Unified API & Error Contracts**:
   - Success: `{ "success": true, "message": "...", "data": { ... } }`
   - Failure: `{ "success": false, "message": "...", "errors": [ ... ] }`
   - Never expose internal database IDs, raw stack traces, or credentials in public responses.

---

## 2. Low-End Device Performance & Subtle Animation Standard

### 2.1 The 60 FPS Rule (Why Typical Web Animations Cause Lag)
On budget devices (e.g., entry-level Android devices or older dual-core laptops), JavaScript-driven animation runtimes (such as heavy physics engines or Lottie JSON players) monopolize the main browser thread. Furthermore, animating CSS properties that trigger **Layout Reflow** or **Paint** (such as `height`, `width`, `top`, `margin`, `box-shadow`, or `filter: blur`) forces the CPU to recalculate geometry on every single frame, causing severe frame drops and jank.

### 2.2 InForge Animation Rules (Strictly Enforced)
| Rule | Implementation | Rationale |
| :--- | :--- | :--- |
| **GPU Compositing Only** | Only animate `opacity` and `transform: translate3d(x, y, 0)` / `scale()` | Handled directly by GPU compositing layer without recalculating DOM layout. |
| **Micro-Durations** | Fades: `150ms ease-out`<br>Drawers/Modals: `200ms cubic-bezier(0.16, 1, 0.3, 1)` | Transitions feel instant, crisp, and responsive rather than sluggish or intrusive. |
| **Zero Layout Shifts** | Fixed-dimension skeleton loaders with a gentle CSS opacity pulse (`@keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } }`) | Eliminates Cumulative Layout Shift (CLS) and avoids heavy shimmering gradients. |
| **No Heavy Libraries** | Pure CSS transitions / Tailwind utility classes (`transition-all` is prohibited; use specific `transition-opacity` or `transition-transform`) | Saves 40–80 KB in bundle size and eliminates JS runtime execution overhead. |
| **Smooth Scrolling** | Native CSS `scroll-behavior: smooth` with passive wheel/touch event listeners | Zero CPU jank during inbox scrolling. |
| **Accessibility & Low Power** | `@media (prefers-reduced-motion: reduce) { * { transition-duration: 0.01ms !important; } }` | Automatically disables transitions on battery-saver mode or user preference. |

---

## 3. UI/UX & Design System Architecture

### 3.1 Dual Theme Palette (Semantic Tokens)
Instead of hardcoded hex values or generic purple/indigo templates, InForge uses functional, CSS variable-driven semantic tokens:

```css
/* Light Mode (Clean, High-Contrast, Crisp Professional) */
:root {
  --bg-primary: #ffffff;
  --bg-secondary: #f8fafc;
  --bg-tertiary: #f1f5f9;
  --border-subtle: #e2e8f0;
  --border-strong: #cbd5e1;
  --text-primary: #0f172a;
  --text-secondary: #475569;
  --text-muted: #94a3b8;
  --accent: #0284c7;           /* Balanced Sky-Blue */
  --accent-hover: #0369a1;
  --accent-subtle: #e0f2fe;
  --danger: #dc2626;
  --warning: #d97706;
  --success: #16a34a;
}

/* Dark Mode (Deep OLED/Charcoal, Zero Eye-Strain) */
[data-theme="dark"] {
  --bg-primary: #0b0f19;      /* Deep obsidian, not pitch black */
  --bg-secondary: #111827;    /* Subtle elevated surface */
  --bg-tertiary: #1f2937;     /* High surface */
  --border-subtle: #1e293b;
  --border-strong: #334155;
  --text-primary: #f8fafc;
  --text-secondary: #94a3b8;
  --text-muted: #64748b;
  --accent: #38bdf8;
  --accent-hover: #7dd3fc;
  --accent-subtle: rgba(56, 189, 248, 0.12);
  --danger: #ef4444;
  --warning: #f59e0b;
  --success: #22c55e;
}
```

### 3.2 Typography Strategy
- Fonts are imported via Google Fonts with `font-display: swap` for instant text rendering without FOIT (Flash of Invisible Text).
- **Interactive Font Switcher**: A live in-app preview component allows toggling between:
  1. **Geist**: Modern, precise, crafted by Vercel for high-density dashboards.
  2. **Plus Jakarta Sans**: Warm, geometric, elegant modern grotesque.
  3. **Outfit**: Clean, contemporary, highly readable at all scales.

---

## 4. Phase 1: The 12 Subphases Execution Plan

Below is the complete, granular roadmap dividing Phase 1 into 12 detailed, sequential subphases:

```mermaid
flowchart TD
    SP1[Subphase 1.1: Database Foundation & Schema] --> SP2[Subphase 1.2: Server Core & Error Handler]
    SP2 --> SP3[Subphase 1.3: AES-256-GCM Crypto Vault]
    SP3 --> SP4[Subphase 1.4: Google OAuth 2.0 & Session]
    SP4 --> SP5[Subphase 1.5: Gmail API Client & Auto-Refresh]
    SP5 --> SP6[Subphase 1.6: Gmail Delta Sync Engine]
    SP6 --> SP7[Subphase 1.7: Tier-1 Deterministic Classifier]
    SP7 --> SP8[Subphase 1.8: Emails API Endpoints & Query Layer]
    SP8 --> SP9[Subphase 1.9: Client Theme & 60fps Animation Tokens]
    SP9 --> SP10[Subphase 1.10: Client Auth Context & Layout Shell]
    SP10 --> SP11[Subphase 1.11: Responsive Inbox Table & Skeletons]
    SP11 --> SP12[Subphase 1.12: Detail Drawer, Sync Trigger & E2E Test]
```

---

### Subphase 1.1: Database Foundation & Prisma Schema Architecture
- **Objective**: Establish the persistent data layer on Neon PostgreSQL with 10 production-ready models, compound indexes, and foreign key relations.
- **Files Involved**:
  - `server/prisma/schema.prisma`
  - `server/prisma.config.ts`
- **Key Deliverables**:
  - Implement full consolidated schema:
    1. `User`: Primary identity, auth metadata, timestamps.
    2. `Account`: Connected Google accounts, encrypted tokens, `historyId` cursor, sync status enum (`IDLE`, `SYNCING`, `FAILED`).
    3. `Email`: Stored message metadata (`googleMessageId`, `threadId`, `sender`, `subject`, `internalDate`, `category`, `trustScore`, `riskScore`, `rawHeaders`).
    4. `ActionProposal`, `ActionHistory`, `SafetyPolicy`, `SenderTrust`, `DraftResponse`, `SyncLog`, `WeeklyMetric`.
  - Add compound indexes: `@@index([accountId, internalDate(sort: Desc)])`, `@@index([accountId, category])`, `@@unique([googleMessageId])`.
- **Verification**: Run `npx prisma db push` to synchronize schema with Neon PostgreSQL; verify table structures and relations.

---

### Subphase 1.2: Server Core, Environment Validation & Centralized Error Handler
- **Objective**: Build the Express 5 server bootstrapper, robust Zod environment validation, and centralized error handler enforcing unified API contracts.
- **Files Involved**:
  - `server/src/config/env.js`
  - `server/src/config/prisma.js`
  - `server/src/middlewares/errorHandler.middleware.js`
  - `server/src/utils/response.js`
  - `server/src/app.js`
  - `server/server.js`
- **Key Deliverables**:
  - `env.js`: Zod schema validating `PORT`, `DATABASE_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `ENCRYPTION_KEY`, `JWT_SECRET`, `FRONTEND_URL`.
  - `errorHandler.middleware.js`: Intercepts all operational, Prisma, Zod, and unexpected errors; formats them into `{ success: false, message: '...', errors: [...] }`. Never exposes internal DB metadata or stack traces in production.
  - `response.js`: Standard `{ success: true, message: '...', data: {...} }` helper.
  - `app.js` & `server.js`: CORS configured for `http://localhost:5173` with credentials, JSON parsing, healthcheck endpoint (`GET /api/health`), port 3000 listener with graceful shutdown.
- **Verification**: Run `node server.js`, verify clean startup, ping `GET /api/health`, test intentional 404 and invalid routes to verify unified error format.

---

### Subphase 1.3: AES-256-GCM Cryptographic Token Vault
- **Objective**: Securely encrypt and decrypt OAuth refresh tokens and sensitive credentials using authenticated AES-256-GCM encryption.
- **Files Involved**:
  - `server/src/services/crypto.service.js`
- **Key Deliverables**:
  - `encrypt(plainText)`: Generates a cryptographically secure 16-byte random IV, encrypts with `aes-256-gcm`, extracts 16-byte authentication tag, returns composite string: `iv:authTag:encryptedHex`.
  - `decrypt(encryptedString)`: Parses `iv`, `authTag`, and `ciphertext`; verifies authenticity via GCM tag; returns decrypted plain text or throws on tampering.
  - Zero plain-text token exposure across database, logs, and public responses.
- **Verification**: Execute an isolated unit test validating encryption, decryption, invalid key rejection, and tampering detection.

---

### Subphase 1.4: Google OAuth 2.0 Flow & Session Management
- **Objective**: Build end-to-end Google OAuth 2.0 authentication flow with offline refresh token acquisition and secure HTTP-only JWT sessions.
- **Files Involved**:
  - `server/src/services/googleOAuth.service.js`
  - `server/src/middlewares/auth.middleware.js`
  - `server/src/controllers/auth.controller.js`
  - `server/src/routes/auth.routes.js`
  - `server/src/routes/index.js`
- **Key Deliverables**:
  - `GET /api/auth/google`: Generates Google OAuth consent URL with `access_type=offline`, `prompt=consent`, and required scopes (`gmail.modify`, `gmail.compose`, `userinfo.email`, `userinfo.profile`).
  - `GET /api/auth/google/callback`: Exchanges authorization code for tokens, retrieves Google profile, encrypts refresh token with AES-256-GCM, upserts `User` and `Account` in Prisma, generates JWT, and sets secure HTTP-only cookie.
  - `auth.middleware.js`: Reads and verifies JWT cookie, attaches authenticated `req.user` and primary `accountId`.
  - `GET /api/me`: Returns sanitized authenticated user profile and connected account statuses.
  - `POST /api/auth/logout`: Clears session cookie and invalidates session.
- **Verification**: Perform browser OAuth authorization; verify database upsert, encrypted token storage, and valid `/api/me` response.

---

### Subphase 1.5: Gmail API Service & Silent Token Refresh Mechanism
- **Objective**: Construct resilient Gmail API service wrappers with automatic, transparent token renewal when access tokens expire.
- **Files Involved**:
  - `server/src/services/gmail.service.js`
- **Key Deliverables**:
  - `getAuthenticatedClient(accountId)`: Retrieves encrypted refresh token from database, decrypts it via Crypto Vault, initializes Google OAuth2 client, attaches refresh event listener to automatically persist fresh access tokens.
  - `fetchMessageBatch(client, messageIds)`: Batches Gmail message requests using `format: 'METADATA'` and header filtering (`Subject`, `From`, `To`, `Date`, `List-Unsubscribe`, `Precedence`) to conserve 90%+ network payload and API quota.
  - Rate limiting & backoff: Handles Gmail HTTP 429 and 503 errors using exponential jitter backoff.
- **Verification**: Fetch message headers for an authenticated user and verify token refresh executes silently without requiring re-login.

---

### Subphase 1.6: Gmail Delta Sync Engine & History Cursor Architecture
- **Objective**: Implement the high-performance delta sync engine capable of initial mailbox backfill and incremental updates via `historyId`.
- **Files Involved**:
  - `server/src/services/sync.service.js`
  - `server/src/controllers/sync.controller.js`
  - `server/src/routes/sync.routes.js`
- **Key Deliverables**:
  - **Initial Backfill**: Fetches recent 250 messages / last 30 days via `users.messages.list`, fetches metadata in batches of 50, idempotently upserts into PostgreSQL, and records initial `historyId`.
  - **Incremental Sync**: Uses `users.history.list(startHistoryId)` to capture new arrivals, label changes, and deletions since last sync.
  - **Cursor Invalidation Recovery**: If `historyId` expires (Gmail HTTP 404/410), automatically logs warning in `SyncLog` and falls back to a clean reconciliation sync.
  - `POST /api/sync/manual`: Endpoint to trigger synchronization on demand.
  - `GET /api/sync/status`: Polling endpoint returning current sync state (`IDLE`, `SYNCING`, `FAILED`) and last sync timestamp.
- **Verification**: Trigger initial sync, inspect imported records in database, send test email to Gmail inbox, trigger delta sync, verify new email is ingested with updated `historyId`.

---

### Subphase 1.7: Tier-1 Deterministic Classifier Engine
- **Objective**: Build zero-cost, regex- and header-based deterministic classifier that categorizes 80%+ of inbox volume without burning AI quota.
- **Files Involved**:
  - `server/src/services/classifier.service.js`
- **Key Deliverables**:
  - **Newsletters / Bulk**: Detects `List-Unsubscribe` header, `Precedence: bulk` header, or ESP sender domains (`substack.com`, `mailchimp.com`, `medium.com`, `convertkit.com`).
  - **Receipts / Transactions**: Evaluates subject regex (`invoice`, `receipt`, `order confirmation`, `payment received`, `billing statement`, `your subscription`) + transactional sender patterns (`stripe.com`, `paypal.com`, `amazon.com`, `apple.com`).
  - **Protected / Sensitive**: Matches strict keywords (`tax`, `legal`, `court`, `bank statement`, `password reset`, `security alert`, `2fa`, `verification code`). Emails tagged as Protected are locked against destructive actions.
  - **Important / Personal**: High-priority one-to-one conversational emails without bulk headers.
  - Auto-evaluates each email during sync ingestion and assigns `category` field (`NEWSLETTER`, `RECEIPT`, `PROTECTED`, `PERSONAL`, `UNKNOWN`).
- **Verification**: Run classification test suite across sample header sets to verify 100% accuracy on deterministic cases.

---

### Subphase 1.8: Emails API Endpoints & Query Layer
- **Objective**: Build high-performance, filterable, and paginated email query endpoints with Zod validation.
- **Files Involved**:
  - `server/src/validators/emails.schema.js`
  - `server/src/controllers/emails.controller.js`
  - `server/src/routes/emails.routes.js`
- **Key Deliverables**:
  - `emails.schema.js`: Zod schema validating query parameters (`page`, `limit`, `category`, `search`, `sortBy`, `unreadOnly`).
  - `GET /api/emails`: Cursor/offset paginated email listing filtered by account. Supports full-text search across sender and subject, and category filtering (`ALL`, `NEWSLETTER`, `RECEIPT`, `PROTECTED`).
  - `GET /api/emails/:id`: Retrieves full metadata, headers, snippet, and classification tags for a specific message.
  - Compound database query optimizations ensuring `< 30ms` query latency on Neon PostgreSQL.
- **Verification**: Query `/api/emails` with pagination, category filters, and search queries; verify response structure adheres to `{ success: true, message, data: { emails, total, page, totalPages } }`.

---

### Subphase 1.9: Client Foundation, Dual-Theme Tokens & 60 FPS Animation System
- **Objective**: Establish the client design system in Tailwind CSS v4 with semantic CSS variables, zero-FOUC theme switching, and hardware-accelerated animations.
- **Files Involved**:
  - `client/src/index.css`
  - `client/src/context/ThemeContext.jsx`
  - `client/src/hooks/useTheme.js`
  - `client/index.html`
- **Key Deliverables**:
  - `index.css`: Define CSS custom properties for Light and Dark themes, font stacks, and GPU-only animation tokens:
    - Fades: `transition: opacity 150ms ease-out;`
    - Slides: `transition: transform 200ms cubic-bezier(0.16, 1, 0.3, 1);`
    - Reduced motion override: `@media (prefers-reduced-motion: reduce)`.
  - `ThemeContext.jsx`: Provides theme toggle (`light` / `dark`), synchronizes with `localStorage`, and updates `document.documentElement[data-theme]` synchronously before mount to prevent Flash of Unstyled Content (FOUC).
  - Typography Preview Loader: Dynamic font family toggling for Geist, Plus Jakarta Sans, and Outfit.
- **Verification**: Verify zero-FOUC theme toggling in browser; inspect computed styles to ensure transitions only target `opacity` and `transform`.

---

### Subphase 1.10: Client Authentication, API Client & Layout Shell
- **Objective**: Build the authenticated application shell, Axios interceptors, responsive layout navigation, and global auth state.
- **Files Involved**:
  - `client/src/api/client.js`
  - `client/src/api/auth.api.js`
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
  - `client.js`: Axios instance configured with `baseURL: 'http://localhost:3000'`, `withCredentials: true`, and global 401 interceptor redirecting to login.
  - `AuthContext.jsx`: Loads user profile on boot via `/api/me`, manages loading states, and exposes `user`, `account`, and `logout()`.
  - `Sidebar.jsx`: Desktop collapsible navigation (Inbox, Triage, History, Safety, Replies, Analytics) with active route highlighting.
  - `Header.jsx`: Top navigation bar with user avatar, account email, live sync status badge, theme toggle button, and font selector.
  - `MobileNav.jsx`: Fixed bottom bar for small screens (375px–768px) with icon-only active indicators.
  - `AppLayout.jsx`: Responsive layout container with `<Outlet />`.
  - `LandingPage.jsx`: Public landing page with "Connect Gmail" OAuth CTA.
- **Verification**: Test unauthenticated redirect to LandingPage, successful login to AppLayout, desktop sidebar collapse, and mobile bottom bar visibility on small viewports.

---

### Subphase 1.11: Responsive Inbox Table & Zero-CLS Skeletons
- **Objective**: Implement the high-density, responsive email list with category filter tabs and zero-layout-shift skeleton loaders.
- **Files Involved**:
  - `client/src/api/emails.api.js`
  - `client/src/hooks/useEmails.js`
  - `client/src/hooks/useDebounce.js`
  - `client/src/components/ui/Skeleton.jsx`
  - `client/src/components/ui/Badge.jsx`
  - `client/src/components/inbox/CategoryFilters.jsx`
  - `client/src/components/inbox/EmailTable.jsx`
  - `client/src/components/inbox/EmailRow.jsx`
  - `client/src/pages/InboxPage.jsx`
- **Key Deliverables**:
  - `useEmails.js`: Custom hook managing pagination, category filter state, search term, loading state, and error handling.
  - `Skeleton.jsx`: Fixed-height, gently pulsing placeholder rows that maintain exact layout dimensions during fetches (0 Cumulative Layout Shift).
  - `CategoryFilters.jsx`: Filter pills (`All`, `Newsletters`, `Receipts`, `Protected`) with instant active state indicators.
  - `EmailRow.jsx`: Displays sender name, email address, subject line snippet, internal date, and category badge with subtle hover transition (`transform: scale(1.002)`).
  - `EmailTable.jsx`: Clean, accessible table container with empty states and pagination controls.
- **Verification**: Verify category tab switching, search debouncing, skeleton loading smoothness, and table layout integrity on both mobile (375px) and desktop (1440px).

---

### Subphase 1.12: Email Detail Drawer, Live Sync Trigger & End-to-End Integration
- **Objective**: Complete Phase 1 with an accessible slide-over detail drawer, manual sync trigger button, and full end-to-end operational verification.
- **Files Involved**:
  - `client/src/components/inbox/EmailDetailDrawer.jsx`
  - `client/src/context/SyncContext.jsx`
  - `client/src/hooks/useSync.js`
  - `client/src/components/ui/Button.jsx`
  - Integration across client & server
- **Key Deliverables**:
  - `EmailDetailDrawer.jsx`: Slide-over drawer rendered via React Portal with GPU hardware-accelerated slide (`transform: translate3d(0, 0, 0)`) and backdrop opacity fade (`transition: opacity 150ms`). Shows complete header inspection, sender trust, category metadata, and snippet.
  - `SyncContext.jsx` & `useSync.js`: Manages manual sync button trigger (`POST /api/sync/manual`), polls `/api/sync/status` during synchronization, and automatically refreshes email list upon completion with toast notification.
  - Full End-to-End Walkthrough:
    1. User connects Google Account via OAuth.
    2. Server initiates initial backfill and Tier-1 deterministic classification.
    3. User lands on Inbox page with active emails populated.
    4. User filters by Newsletters, Receipts, and Protected.
    5. User clicks an email to inspect details in the slide-over drawer.
    6. User toggles Dark/Light theme and tests font preview.
    7. User triggers manual sync and sees real-time sync progress indicator.
- **Verification**: Complete the full user journey; verify 60 FPS performance, zero console errors, zero layout shifts, and all test criteria passed.

---

## 5. Phase 1 Verification & Acceptance Checklist
- [ ] **1.1**: Database schema deployed to Neon PostgreSQL with 0 migration errors.
- [ ] **1.2**: Express 5 server running on port 3000 with Zod env validation and unified error handling.
- [ ] **1.3**: AES-256-GCM crypto service passes round-trip encryption/decryption unit test.
- [ ] **1.4**: Google OAuth 2.0 flow successfully issues HTTP-only JWT session and stores encrypted tokens.
- [ ] **1.5**: Gmail API service transparently refreshes access tokens without user interruption.
- [ ] **1.6**: Delta sync engine successfully ingests emails and updates `historyId` cursor.
- [ ] **1.7**: Tier-1 classifier correctly tags Newsletters, Receipts, and Protected items deterministically.
- [ ] **1.8**: `/api/emails` endpoint returns paginated, category-filtered results with unified response format.
- [ ] **1.9**: Client boots with zero-FOUC dual theme and GPU-only animation tokens.
- [ ] **1.10**: Layout shell renders collapsible desktop sidebar and mobile bottom nav cleanly.
- [ ] **1.11**: Inbox table renders emails with zero-CLS skeleton loaders and instant category filtering.
- [ ] **1.12**: Email detail drawer slides smoothly at 60 FPS on low-end device profiles; manual sync updates mailbox.

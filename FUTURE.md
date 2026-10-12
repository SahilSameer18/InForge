# Technical Implementation Plan: 3 Flagship InForge Features

This plan outlines the architecture, data schemas, background worker pipelines, API endpoints, and UI designs for the 3 flagship features:
1. **The Ghost Tracker** *(Sent-Mail "Ball in Their Court" Follow-up Engine)*
2. **The SaaS Renewal Sentinel** *(Pre-Charge & Price-Hike Early Warning System)*
3. **The Commitment Tracker** *(Automated Promises & Accountability Ledger)*

All three features strictly preserve InForge’s non-negotiable architectural invariants:
- **Zero-Persistence Privacy**: No email message bodies are ever stored in PostgreSQL.
- **AI Proposes, Code Disposes**: AI extracts structured data; deterministic validation and human approvals control all state changes.
- **Draft-Only Boundary**: The app *never* auto-sends emails; it only creates native Gmail drafts (`users.drafts.create`).

---

## 1. Feature 1: The Ghost Tracker ("Ball in Their Court")

### 1.1 The Problem & Mechanism
When you send an email asking a question (*"Can we meet Tuesday?"* or *"Please review the attached contract"*), the conversation moves to Gmail's `SENT` box. If the recipient doesn't reply, the thread is easily forgotten.

The **Ghost Tracker** checks threads where:
1. The **last message in the thread was sent by YOU** (`From: userEmail`).
2. The message contained an outbound inquiry or request.
3. **$\ge N$ days have passed** (configurable: default 3 days, max 14 days) with **zero inbound reply**.
4. The thread has not already been archived or resolved.

```
                              GHOST TRACKER PIPELINE
                              
   [ Sync Worker ] ---> Detects Outbound Message in SENT
                              |
                              v
   [ Postgres DB ] ---> Stores Thread Metadata (lastSentAt, recipient, threadId)
                              |
                              v
   [ Cron / BullMQ ] -> Runs Daily: Checks threads where:
                        (NOW() - lastSentAt >= 3 days) AND (lastMessageSender == USER)
                              |
                              v
   [ UI Alert ] -------> Surfaces "Ghosted" Thread (e.g., "Mike - 4 days ago")
                              |
                              v [User Clicks "Draft Gentle Bump"]
   [ Gemini AI ] ------> Fetches last sent message transiently from Gmail
                         Drafts polite follow-up -> Saves to native Gmail Drafts
```

### 1.2 Database Schema Additions (`schema.prisma`)
```prisma
model GhostThread {
  id              String         @id @default(uuid())
  userId          String
  accountId       String
  threadId        String
  subject         String
  recipientEmail  String
  recipientName   String?
  lastSentAt      DateTime
  daysSilent      Int            @default(0)
  status          GhostStatus    @default(ACTIVE) // ACTIVE, RESOLVED, DISMISSED
  hasDraft        Boolean        @default(false)
  gmailDraftId    String?
  createdAt       DateTime       @default(now())
  updatedAt       DateTime       @updatedAt

  user            User           @relation(fields: [userId], references: [id], onDelete: Cascade)
  account         EmailAccount   @relation(fields: [accountId], references: [id], onDelete: Cascade)

  @@unique([accountId, threadId])
  @@index([accountId, status, lastSentAt(sort: Asc)])
}

enum GhostStatus {
  ACTIVE
  RESOLVED
  DISMISSED
}
```

### 1.3 Core Algorithm & Ingestion Engine
1. **Delta Ingestion**: During regular sync, when a message has the `SENT` label, InForge records or updates `GhostThread`:
   - `lastSentAt = message.internalDate`
   - `recipientEmail = extractToHeader(message)`
   - `status = ACTIVE`
2. **Inbound Reply Cancellation**: If an incoming email arrives for an existing `threadId` from someone other than the user:
   - `GhostThread.status` immediately flips to `RESOLVED`.
   - The ghost alert disappears automatically.
3. **Scheduled Evaluator (`inforge-ghost-evaluator`)**:
   - Runs every 6 hours via BullMQ repeatable job.
   - Queries `GhostThread` where `status = ACTIVE` and `lastSentAt <= NOW() - INTERVAL '3 DAYS'`.
   - Calculates `daysSilent = FLOOR((NOW() - lastSentAt) / 86400000)`.
4. **"Draft Gentle Bump" Flow**:
   - Endpoint: `POST /api/ghosts/:id/bump`
   - Fetches the last sent email snippet transiently from Gmail.
   - Calls Gemini with a specialized **Polite Follow-up Prompt**:
     > *"Draft a concise, warm, non-pushy follow-up (max 3 sentences) checking in on the previously sent request."*
   - Calls `gmail.users.drafts.create` with `In-Reply-To` and `References` headers set to preserve the thread.
   - Sets `hasDraft = true` and saves `gmailDraftId`.

### 1.4 User Interface in "The Forge"
- **New Tab in Replies Page**: Toggle between **"Waiting on You"** (Reply Radar) and **"Ball in Their Court"** (Ghost Tracker).
- **Ghost Cards**:
  - Displays: Recipient, Subject, and a badge: `👻 4 Days Silent`.
  - Action buttons:
    - **Draft Gentle Bump**: Generates the AI follow-up draft in 1 click.
    - **Open in Gmail**: Direct deep-link to the thread in Gmail.
    - **Dismiss**: Clears the alert if the conversation moved to Slack or WhatsApp.

---

## 2. Feature 2: The SaaS Renewal & Price Hike Sentinel ("Billing Shield")

### 2.1 The Problem & Mechanism
Subscription services (Notion, Adobe, Figma, Amazon Prime, gym memberships) intentionally send quiet, text-heavy renewal notifications days before charging your card. Most people miss them and get hit with surprise annual charges.

The **SaaS Renewal Sentinel** uses a hybrid scanner:
1. **Tier-1 Deterministic Filter**: Scans incoming transactional emails for billing patterns (`"auto-renew"`, `"upcoming payment"`, `"trial will end"`, `"plan renews on"`, `"price increase"`, `"subscription update"`).
2. **Tier-2 Gemini Structured Extraction**: Extracts 4 fields:
   - `serviceName`: e.g. "Adobe Creative Cloud"
   - `amount`: e.g. "$239.88"
   - `renewalDate`: ISO Date string (e.g. "2026-10-24")
   - `cancellationUrl`: Direct link extracted from body/links if available.
   - `alertType`: `UPCOMING_RENEWAL`, `TRIAL_EXPIRATION`, or `PRICE_HIKE`.

```
                        SAAS RENEWAL SENTINEL PIPELINE
                        
   [ Inbound Email ] ---> Matches Billing Regex Pattern
                                |
                                v
   [ Gemini Extraction ] -> Extracts: { serviceName, amount, renewalDate, cancelUrl }
                                |
                                v
   [ RenewalAlert DB ] ---> Persists Metadata ONLY (Zero body text stored)
                                |
                                v
   [ InForge UI ] -------> High-Visibility "Billing Shield" Banner:
                           "⚠️ Adobe will charge $239.88 in 4 days"
                           [Manage / Cancel Subscription Link]
```

### 2.2 Database Schema Additions (`schema.prisma`)
```prisma
model RenewalAlert {
  id              String            @id @default(uuid())
  userId          String
  accountId       String
  emailId         String
  serviceName     String            // e.g. "Adobe Creative Cloud"
  amount          String?           // e.g. "$239.88"
  currency        String?           @default("USD")
  renewalDate     DateTime          // Extracted renewal date
  daysUntilCharge Int               // Dynamic computation (renewalDate - NOW)
  alertType       RenewalAlertType  @default(UPCOMING_RENEWAL)
  cancelUrl       String?           // Direct unsubscribe / billing settings URL
  status          AlertStatus       @default(ACTIVE) // ACTIVE, DISMISSED, ACKNOWLEDGED
  createdAt       DateTime          @default(now())
  updatedAt       DateTime          @updatedAt

  user            User              @relation(fields: [userId], references: [id], onDelete: Cascade)
  account         EmailAccount      @relation(fields: [accountId], references: [id], onDelete: Cascade)
  email           EmailRecord       @relation(fields: [emailId], references: [id], onDelete: Cascade)

  @@index([accountId, status, renewalDate(sort: Asc)])
}

enum RenewalAlertType {
  UPCOMING_RENEWAL
  TRIAL_EXPIRATION
  PRICE_HIKE
}

enum AlertStatus {
  ACTIVE
  DISMISSED
  ACKNOWLEDGED
}
```

### 2.3 Strict Deterministic Safeguards
1. **False-Positive Prevention (Receipt vs. Upcoming Warning)**:
   - Receipts for *past* transactions (`"Payment received"`, `"Thank you for your order"`, `"Your invoice is ready"`) are classified as standard `RECEIPT` and do **not** trigger a `RenewalAlert`.
   - Only emails with **future-tense indicators** (`"will renew"`, `"will be charged on"`, `"upcoming renewal"`, `"prior to expiration"`) trigger the extraction pipeline.
2. **SSRF-Safe Cancel URL**:
   - If an extracted `cancelUrl` is provided, it is sanitized using InForge's existing [safeHttp.js](file:///c:/Users/sahilsameer/Desktop/inforge/server/src/utils/safeHttp.js) domain filter to prevent malicious redirect exploits.
3. **Automatic Expiration**:
   - Once `renewalDate < NOW()`, the alert automatically shifts to `ACKNOWLEDGED` so outdated alerts don't clutter the dashboard.

### 2.4 User Interface in "The Forge"
- **Top-of-Inbox "Billing Shield" Notification Bar**:
  - Displays when an active renewal is within 7 days.
  - Formatted with an amber/red border:
    `⚠️ Adobe Creative Cloud will renew for $239.88 in 4 days (Oct 24)`
  - Action buttons:
    - **[Cancel / Manage Plan]**: Direct link to their billing portal.
    - **[Mark As Kept]**: Dismisses the alert if the user intends to pay.
- **Dedicated "Subscriptions & Renewals" View** inside `CleanCenterPage.jsx`:
  - Shows an upcoming calendar timeline of upcoming SaaS renewals and estimated monthly/annual burn.

---

## 3. Feature 3: The Commitment Tracker ("Implicit Promises Ledger")

### 3.1 The Problem & Mechanism
Many commitments are agreed upon informally in email threads:
- **You promise someone**: *"I'll send the updated pitch deck by Thursday."*
- **Someone promises you**: *"I'll have the staging environment fixed before tomorrow morning."*

Calendar apps only catch explicit calendar invites. The **Commitment Tracker** uses Gemini with structured output validation to extract these promises into an automated **Accountability Ledger**.

```
                        COMMITMENT TRACKER PIPELINE
                        
   [ New Inbound / Outbound Email ]
                 |
                 v
   [ Fast Regex Gate ] ---> Checks for commitment triggers:
                            ("I will", "I'll", "will send by", "by tomorrow", "promised")
                 |
                 v
   [ Gemini Extraction ] -> Zod Schema Validation:
                            {
                              type: "I_PROMISED" | "THEY_PROMISED",
                              description: "Send pitch deck",
                              deadline: "2026-10-16T17:00:00Z",
                              counterparty: "sarah@acme.com"
                            }
                 |
                 v
   [ Commitment DB ] -----> Saved to Lightweight Accountability Ledger
                 |
                 v
   [ UI Checklist ] ------> Embedded Alongside Inbox with Countdown Badges
```

### 3.2 Database Schema Additions (`schema.prisma`)
```prisma
model Commitment {
  id              String           @id @default(uuid())
  userId          String
  accountId       String
  emailId         String
  threadId        String
  type            CommitmentType   // I_PROMISED, THEY_PROMISED
  description     String           // e.g., "Send revised pitch deck"
  counterparty    String           // Contact email / name
  deadline        DateTime?        // Parsed target completion date
  status          CommitmentStatus @default(PENDING) // PENDING, COMPLETED, DISMISSED
  createdAt       DateTime         @default(now())
  updatedAt       DateTime         @updatedAt

  user            User             @relation(fields: [userId], references: [id], onDelete: Cascade)
  account         EmailAccount     @relation(fields: [accountId], references: [id], onDelete: Cascade)
  email           EmailRecord      @relation(fields: [emailId], references: [id], onDelete: Cascade)

  @@index([accountId, status, deadline(sort: Asc)])
}

enum CommitmentType {
  I_PROMISED
  THEY_PROMISED
}

enum CommitmentStatus {
  PENDING
  COMPLETED
  DISMISSED
}
```

### 3.3 Gemini Structured Prompting Specification
```javascript
const CommitmentExtractionSchema = z.object({
  hasCommitment: z.boolean(),
  commitments: z.array(z.object({
    type: z.enum(["I_PROMISED", "THEY_PROMISED"]),
    description: z.string().max(120),
    deadline: z.string().nullable().describe("ISO 8601 date string if deadline is mentioned or inferable"),
    counterparty: z.string()
  }))
});
```

- **Fail-Closed Safeguard**: If `hasCommitment` is false or confidence is low, zero database records are created.
- **Privacy Guarantee**: Only the 1-sentence commitment description (e.g., *"Send updated budget report"*) is stored. The rest of the email body is discarded immediately after extraction.

### 3.4 User Interface in "The Forge"
- **Collapsible "Promises & Tasks" Drawer** in the Inbox:
  - Tab 1: **"I Promised"** (Your to-do obligations to others).
  - Tab 2: **"They Promised"** (Items colleagues or clients owe you).
- **Checklist Item**:
  - `[ ] Send revised deck to Sarah` (Badge: `Due Tomorrow, 5 PM`)
  - Clicking the checkmark marks it `COMPLETED`.
  - Clicking the item opens the original email thread in the split-pane reader.

---

## 4. Architectural Integration & File Map

To build all 3 features cleanly without bloating the codebase, here is where each component lives:

| Layer | New / Modified Files | Responsibility |
| :--- | :--- | :--- |
| **Prisma Schema** | [schema.prisma](file:///c:/Users/sahilsameer/Desktop/inforge/server/prisma/schema.prisma) | Add `GhostThread`, `RenewalAlert`, and `Commitment` models with compound indexes. |
| **Services** | `server/src/services/ghostTracker.service.js` | Evaluates silent outbound threads, checks reply status, and enqueues bump drafts. |
| **Services** | `server/src/services/renewalSentinel.service.js` | Detects future auto-renewals, parses amounts/dates, and generates renewal alerts. |
| **Services** | `server/src/services/commitment.service.js` | Extracts conversational promises and manages commitment lifecycle. |
| **Workers** | `server/src/workers/ghost.worker.js` | Background evaluator scanning for expired reply intervals. |
| **Controllers** | `server/src/controllers/features.controller.js` | Unified REST endpoints for ghosts, renewals, and commitments. |
| **Frontend UI** | `client/src/pages/GhostTrackerView.jsx` | "Ball in Their Court" radar board. |
| **Frontend UI** | `client/src/components/BillingShieldBanner.jsx` | High-visibility upcoming renewal card. |
| **Frontend UI** | `client/src/components/CommitmentsDrawer.jsx` | Interactive promises checklist. |

---

## 5. Phased Execution Roadmap

```
PHASE 5.1: Database Schema & Migration
  - Add GhostThread, RenewalAlert, Commitment models to schema.prisma.
  - Run prisma migrate dev to establish relational tables and indexes.

PHASE 5.2: The SaaS Renewal Sentinel Engine
  - Implement Tier-1 regex pattern matcher for future-tense billing notices.
  - Implement Gemini extraction schema for { amount, date, service, url }.
  - Build BillingShieldBanner component in the client.

PHASE 5.3: The Ghost Tracker Engine
  - Update sync.service.js to track outbound SENT messages.
  - Implement 3-day silence evaluator cron worker.
  - Wire Gemini "Draft Gentle Bump" pipeline to native Gmail Drafts.
  - Build "Ball in Their Court" tab in RepliesPage.jsx.

PHASE 5.4: The Commitment Tracker Engine
  - Implement conversational promise extractor with Zod schema.
  - Build CommitmentsDrawer.jsx checklist in the client inbox.
  - Connect 1-click completion and dismissal endpoints.

PHASE 5.5: End-to-End Hardening & Integration Tests
  - Test zero body persistence across all 3 services.
  - Verify CAS state transitions and idempotency.
  - Test Gmail draft creation without send scope violations.
```

---

## 6. Summary: Why This Trio Transforms InForge

1. **Ghost Tracker** turns InForge from a passive email cleaner into an **active deal and relationship saver**.
2. **Renewal Sentinel** provides **immediate financial value**, saving users real money before unexpected credit card charges hit.
3. **Commitment Tracker** eliminates the mental anxiety of forgetting casual work obligations made over email.

All three features respect InForge's core identity: **Zero-Persistence Privacy, AI-Proposed Safety, and Sub-20ms Speed.**

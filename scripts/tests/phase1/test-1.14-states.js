import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "../../..");

/**
 * Subphase 1.14 Test Suite: Onboarding, Error & Reconnect States
 * Verifies FirstSyncProgress onboarding backfill, ReconnectBanner recovery,
 * LoginPage OAuth cancellation handling, and modular EmptyState components.
 */
export async function run() {
  console.log("--- Running Test 1.14: Onboarding, Error & Reconnect States ---");

  const emptyStatePath = path.join(rootDir, "client/src/components/feedback/EmptyState.jsx");
  const firstSyncPath = path.join(rootDir, "client/src/components/onboarding/FirstSyncProgress.jsx");
  const reconnectBannerPath = path.join(rootDir, "client/src/components/feedback/ReconnectBanner.jsx");
  const appLayoutPath = path.join(rootDir, "client/src/AppLayout.jsx");
  const emailListPath = path.join(rootDir, "client/src/components/inbox/EmailList.jsx");
  const inboxPagePath = path.join(rootDir, "client/src/pages/InboxPage.jsx");
  const loginPagePath = path.join(rootDir, "client/src/pages/LoginPage.jsx");
  const distAssetsDir = path.join(rootDir, "client/dist/assets");

  // --------------------------------------------------------------------------
  // ASSERTION 1: Reusable EmptyState Component
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(emptyStatePath), "client/src/components/feedback/EmptyState.jsx must exist");
  const emptyStateCode = fs.readFileSync(emptyStatePath, "utf-8");

  assert.match(emptyStateCode, /export\s+default\s+function\s+EmptyState/, "EmptyState must export default function");
  assert.match(emptyStateCode, /role=['"]status['"]/, "EmptyState must define WAI-ARIA role='status'");
  assert.match(emptyStateCode, /touch-target/, "EmptyState buttons must enforce >=44px touch targets");
  assert.match(emptyStateCode, /stamp-press/, "EmptyState buttons must consume .stamp-press micro-interaction");
  console.log("  [1/8] Reusable EmptyState component architecture & ARIA semantics: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 2: FirstSyncProgress Initial Onboarding Screen
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(firstSyncPath), "client/src/components/onboarding/FirstSyncProgress.jsx must exist");
  const firstSyncCode = fs.readFileSync(firstSyncPath, "utf-8");

  assert.match(firstSyncCode, /export\s+default\s+function\s+FirstSyncProgress/, "FirstSyncProgress must export default function");
  assert.match(firstSyncCode, /useSync/, "FirstSyncProgress must consume useSync() hook");
  assert.match(firstSyncCode, /role=['"]status['"]/, "FirstSyncProgress must define WAI-ARIA role='status'");
  assert.match(firstSyncCode, /aria-live=['"]polite['"]/, "FirstSyncProgress must enforce polite screen reader updates");
  assert.match(firstSyncCode, /Forging Your Mailbox Security Index/, "FirstSyncProgress must display authoritative display title");
  assert.match(firstSyncCode, /Zero-Persistence Body Architecture/, "FirstSyncProgress must reinforce Zero-Persistence invariant");
  assert.match(firstSyncCode, /Rule 1 Invariant Guarantee/, "FirstSyncProgress must reinforce Rule 1 invariant");
  console.log("  [2/8] FirstSyncProgress onboarding backfill architecture & invariant guarantees: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 3: ReconnectBanner Disconnected Account Alert
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(reconnectBannerPath), "client/src/components/feedback/ReconnectBanner.jsx must exist");
  const reconnectCode = fs.readFileSync(reconnectBannerPath, "utf-8");

  assert.match(reconnectCode, /export\s+default\s+function\s+ReconnectBanner/, "ReconnectBanner must export default function");
  assert.match(reconnectCode, /useAuth/, "ReconnectBanner must consume useAuth() hook");
  assert.match(reconnectCode, /DISCONNECTED/, "ReconnectBanner must inspect account.status === 'DISCONNECTED'");
  assert.match(reconnectCode, /var\(--rust/, "ReconnectBanner must consume --rust semantic palette tokens");
  assert.match(reconnectCode, /authApi\.getGoogleAuthUrl\(\)/, "ReconnectBanner must link to getGoogleAuthUrl() for 1-click reconnect");
  assert.match(reconnectCode, /role=['"]alert['"]/, "ReconnectBanner must define WAI-ARIA role='alert'");
  assert.match(reconnectCode, /aria-live=['"]assertive['"]/, "ReconnectBanner must announce connection loss assertively");
  console.log("  [3/8] ReconnectBanner recovery trigger, --rust tokens & WAI-ARIA alert semantics: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 4: AppLayout Global Banner Integration
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(appLayoutPath), "client/src/AppLayout.jsx must exist");
  const appLayoutCode = fs.readFileSync(appLayoutPath, "utf-8");

  assert.match(appLayoutCode, /import\s+ReconnectBanner\s+from/, "AppLayout must import ReconnectBanner");
  assert.match(appLayoutCode, /<ReconnectBanner\s*\/>/, "AppLayout must render ReconnectBanner globally in authenticated shell");
  console.log("  [4/8] AppLayout global ReconnectBanner shell mounting: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 5: EmailList State Routing (FirstSync vs EmptyState vs Rows)
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(emailListPath), "client/src/components/inbox/EmailList.jsx must exist");
  const emailListCode = fs.readFileSync(emailListPath, "utf-8");

  assert.match(emailListCode, /import\s+FirstSyncProgress\s+from/, "EmailList must import FirstSyncProgress");
  assert.match(emailListCode, /import\s+EmptyState\s+from/, "EmailList must import EmptyState");
  assert.match(emailListCode, /isInitialSync/, "EmailList must accept and evaluate isInitialSync prop");
  assert.match(emailListCode, /<FirstSyncProgress/, "EmailList must conditionally render FirstSyncProgress");
  assert.match(emailListCode, /<EmptyState/, "EmailList must conditionally render EmptyState for zero-mail states");
  console.log("  [5/8] EmailList conditional switching across onboarding, empty states & rows: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 6: InboxPage Orchestration Props
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(inboxPagePath), "client/src/pages/InboxPage.jsx must exist");
  const inboxPageCode = fs.readFileSync(inboxPagePath, "utf-8");

  assert.match(inboxPageCode, /isInitialSync=\{/, "InboxPage must calculate and pass isInitialSync to EmailList");
  assert.match(inboxPageCode, /category=\{category\}/, "InboxPage must pass active category to EmailList");
  assert.match(inboxPageCode, /searchQuery=\{debouncedSearch\}/, "InboxPage must pass debounced search query to EmailList");
  assert.match(inboxPageCode, /onClearSearch=\{handleClearSearch\}/, "InboxPage must wire onClearSearch callback");
  console.log("  [6/8] InboxPage initial sync & contextual empty state wiring: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 7: LoginPage OAuth Cancellation Handling
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(loginPagePath), "client/src/pages/LoginPage.jsx must exist");
  const loginPageCode = fs.readFileSync(loginPagePath, "utf-8");

  assert.match(loginPageCode, /access_denied/, "LoginPage must test for access_denied query parameter");
  assert.match(loginPageCode, /Connection canceled/, "LoginPage must display reassuring connection canceled message");
  assert.match(loginPageCode, /role=['"]alert['"]/, "LoginPage error container must define role='alert'");
  assert.match(loginPageCode, /var\(--rust/, "LoginPage error container must consume --rust styling");
  console.log("  [7/8] LoginPage non-punitive OAuth cancel handling & error presentation: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 8: Production Bundle Verification
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(distAssetsDir), "client/dist/assets must exist");
  const distFiles = fs.readdirSync(distAssetsDir);
  const jsBundle = distFiles.find((f) => /^index-.*.js$/.test(f));
  const cssBundle = distFiles.find((f) => f.endsWith(".css"));

  assert.ok(jsBundle, "Vite production build must produce a JS bundle");
  assert.ok(cssBundle, "Vite production build must produce a CSS bundle");

  const jsContent = fs.readFileSync(path.join(distAssetsDir, jsBundle), "utf-8");
  assert.match(jsContent, /Forging Your Mailbox Security Index/i, "Production JS bundle must compile FirstSyncProgress copy");
  console.log("  [8/8] Production bundle integrity & compiled state assets: PASSED");

  console.log("Test 1.14: All 8 assertions passed cleanly! ✅\n");
  return true;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run().catch((err) => {
    console.error("Test 1.14 failed with exception:", err);
    process.exit(1);
  });
}

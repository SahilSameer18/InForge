import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "../../../");

export async function run() {
  console.log("--- Running Test 1.12: Adaptive Detail Drawer, Live Sync Trigger & Luxury Skeletons ---");

  const syncApiPath = path.join(projectRoot, "client/src/api/sync.api.js");
  const syncContextPath = path.join(projectRoot, "client/src/context/SyncContext.jsx");
  const useSyncPath = path.join(projectRoot, "client/src/hooks/useSync.js");
  const skeletonPath = path.join(projectRoot, "client/src/components/ui/Skeleton.jsx");
  const buttonPath = path.join(projectRoot, "client/src/components/ui/Button.jsx");
  const drawerPath = path.join(projectRoot, "client/src/components/inbox/EmailDetailDrawer.jsx");
  const inboxPagePath = path.join(projectRoot, "client/src/pages/InboxPage.jsx");
  const protectedRoutePath = path.join(projectRoot, "client/src/routes/ProtectedRoute.jsx");
  const appPath = path.join(projectRoot, "client/src/App.jsx");
  const headerPath = path.join(projectRoot, "client/src/components/layout/Header.jsx");
  const distAssetsDir = path.join(projectRoot, "client/dist/assets");

  // --------------------------------------------------------------------------
  // ASSERTION 1: Layer 4 Service Contract (sync.api.js)
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(syncApiPath), "client/src/api/sync.api.js must exist");
  const syncApiCode = fs.readFileSync(syncApiPath, "utf-8");

  assert.match(syncApiCode, /triggerManualSync\s*\(/, "sync.api.js must define triggerManualSync()");
  assert.match(syncApiCode, /getSyncStatus\s*\(/, "sync.api.js must define getSyncStatus()");
  assert.match(syncApiCode, /\/(api\/)?sync\/manual/, "triggerManualSync must target /sync/manual");
  assert.match(syncApiCode, /\/(api\/)?sync\/\$\{.*\}\/status/, "getSyncStatus must target /sync/:accountId/status");

  const syncApiModule = await import(pathToFileURL(syncApiPath).href);
  const syncApiInstance = syncApiModule.syncApi || syncApiModule.default;
  assert.strictEqual(typeof syncApiInstance.triggerManualSync, "function", "triggerManualSync must be a function");
  assert.strictEqual(typeof syncApiInstance.getSyncStatus, "function", "getSyncStatus must be a function");

  // Adversarial check: getSyncStatus throws if accountId is empty
  await assert.rejects(
    async () => syncApiInstance.getSyncStatus(""),
    /accountId is required/,
    "getSyncStatus must throw error if accountId is omitted"
  );
  console.log("  [1/8] Layer 4 API sync service contract & parameter validation: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 2: Layer 3 & Layer 2 Sync Context & Hook (SyncContext & useSync)
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(syncContextPath), "client/src/context/SyncContext.jsx must exist");
  assert.ok(fs.existsSync(useSyncPath), "client/src/hooks/useSync.js must exist");

  const syncContextCode = fs.readFileSync(syncContextPath, "utf-8");
  const useSyncCode = fs.readFileSync(useSyncPath, "utf-8");

  assert.match(syncContextCode, /export\s+function\s+SyncProvider/, "SyncContext must export SyncProvider");
  assert.match(syncContextCode, /isSyncing/, "SyncContext must manage isSyncing state");
  assert.match(syncContextCode, /lastSyncedAt/, "SyncContext must track lastSyncedAt timestamp");

  assert.match(useSyncCode, /export\s+function\s+useSync/, "useSync.js must export useSync hook");
  assert.match(useSyncCode, /defaultSyncContext/, "useSync must fallback to defaultSyncContext");
  assert.match(useSyncCode, /extractError/, "useSync must normalize network errors via extractError");
  assert.match(useSyncCode, /handleTriggerSync/, "useSync must encapsulate triggerSync workflow");
  console.log("  [2/8] Layer 3 state & Layer 2 useSync orchestration contract: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 3: Luxury Custom Skeleton System Across Contexts
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(skeletonPath), "client/src/components/ui/Skeleton.jsx must exist");
  const skeletonCode = fs.readFileSync(skeletonPath, "utf-8");

  assert.match(skeletonCode, /export\s+function\s+Skeleton\b/, "Must export base Skeleton");
  assert.match(skeletonCode, /export\s+function\s+SkeletonMessage\b/, "Must export SkeletonMessage");
  assert.match(skeletonCode, /export\s+function\s+SkeletonRow\b/, "Must export SkeletonRow");
  assert.match(skeletonCode, /export\s+function\s+SkeletonTable\b/, "Must export SkeletonTable");
  assert.match(skeletonCode, /export\s+function\s+SkeletonDrawer\b/, "Must export bespoke SkeletonDrawer");
  assert.match(skeletonCode, /export\s+function\s+SkeletonShell\b/, "Must export luxury SkeletonShell");
  assert.match(skeletonCode, /export\s+function\s+SkeletonAuth\b/, "Must export luxury SkeletonAuth");
  assert.match(skeletonCode, /export\s+function\s+SkeletonSync\b/, "Must export luxury SkeletonSync");

  assert.match(skeletonCode, /Streaming encrypted body in-memory/, "SkeletonDrawer must default to secure body streaming message");
  assert.match(skeletonCode, /Zero database persistence active/, "SkeletonDrawer must emphasize zero DB persistence");
  assert.match(skeletonCode, /Verifying cryptographic session/, "SkeletonShell must default to session verification message");
  console.log("  [3/8] Custom luxury multi-variant Skeleton system with contextual messages: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 4: Adaptive Detail Drawer Responsive Reflow
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(drawerPath), "client/src/components/inbox/EmailDetailDrawer.jsx must exist");
  const drawerCode = fs.readFileSync(drawerPath, "utf-8");

  assert.match(drawerCode, /xl:w-\[480px\]/, "DetailDrawer must be 480px width on desktop viewports (>=1280px)");
  assert.match(drawerCode, /max-xl:fixed/, "DetailDrawer must adapt to fixed bottom sheet on mobile (<1280px)");
  assert.match(drawerCode, /max-xl:max-h-\[92vh\]/, "DetailDrawer bottom sheet must respect maximum height constraint");
  assert.match(drawerCode, /max-xl:rounded-t-2xl/, "DetailDrawer bottom sheet must feature rounded top corners");
  assert.match(drawerCode, /var\(--ease-drawer\)/, "DetailDrawer must apply var(--ease-drawer) transition timing");
  console.log("  [4/8] Adaptive drawer desktop slide-over (480px) & mobile bottom-sheet reflow: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 5: WAI-ARIA Dialog Semantics & Accessibility
  // --------------------------------------------------------------------------
  assert.match(drawerCode, /role=['"]dialog['"]/, "EmailDetailDrawer must declare role='dialog'");
  assert.match(drawerCode, /aria-modal=['"]true['"]/, "EmailDetailDrawer must declare aria-modal='true'");
  assert.match(drawerCode, /aria-labelledby/, "EmailDetailDrawer must bind accessible title via aria-labelledby");
  assert.match(drawerCode, /key\s*===\s*['"]Escape['"]/, "EmailDetailDrawer must implement keyboard Escape dismissal");
  assert.match(drawerCode, /touch-target/, "EmailDetailDrawer close and action buttons must satisfy touch-target ergonomics");
  console.log("  [5/8] WAI-ARIA dialog semantics, Escape key listener & touch ergonomics: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 6: Zero-Persistence Live In-Memory Body Proxy Invariant
  // --------------------------------------------------------------------------
  assert.match(drawerCode, /emailsApi\s*\.\s*getEmailBody/, "EmailDetailDrawer must invoke emailsApi.getEmailBody() directly");
  assert.match(drawerCode, /AbortController/, "EmailDetailDrawer must cancel in-flight body streams on drawer close/re-selection");
  assert.match(drawerCode, /SkeletonDrawer/, "EmailDetailDrawer must render SkeletonDrawer during in-memory streaming");
  assert.doesNotMatch(drawerCode, /localStorage\.setItem\([^)]*body/, "EmailDetailDrawer must NEVER persist email bodies to localStorage");
  console.log("  [6/8] Zero-persistence live in-memory body proxying & memory purge on close: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 7: Button Primitive & Full Application Wiring
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(buttonPath), "client/src/components/ui/Button.jsx must exist");
  const buttonCode = fs.readFileSync(buttonPath, "utf-8");
  assert.match(buttonCode, /stamp-press/, "Button primitive must consume .stamp-press micro-interaction");
  assert.match(buttonCode, /touch-target/, "Button primitive must enforce >=44px mobile touch ergonomics");

  const inboxPageCode = fs.readFileSync(inboxPagePath, "utf-8");
  assert.match(inboxPageCode, /EmailDetailDrawer/, "InboxPage must render EmailDetailDrawer");
  assert.match(inboxPageCode, /useSync/, "InboxPage must consume useSync for live mailbox refresh");
  assert.match(inboxPageCode, /triggerSync/, "InboxPage must trigger sync on user click");

  const protectedRouteCode = fs.readFileSync(protectedRoutePath, "utf-8");
  assert.match(protectedRouteCode, /SkeletonShell/, "ProtectedRoute must render luxury SkeletonShell during session check");

  const appCode = fs.readFileSync(appPath, "utf-8");
  assert.match(appCode, /SyncProvider/, "App.jsx must wrap routes inside SyncProvider");

  const headerCode = fs.readFileSync(headerPath, "utf-8");
  assert.match(headerCode, /useSync/, "Header must wire SyncIndicator to live useSync state");
  console.log("  [7/8] Button primitive micro-interactions & end-to-end component wiring: PASSED");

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
  assert.match(jsContent, /dialog/i, "Production JS bundle must include compiled dialog ARIA semantics");
  assert.match(jsContent, /sync/i, "Production JS bundle must include compiled sync logic");
  console.log("  [8/8] Production bundle integrity & compiled assets verification: PASSED");

  console.log("Test 1.12: All 8 assertions passed cleanly! ✅\n");
  return true;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run().catch((err) => {
    console.error("Test 1.12 failed with exception:", err);
    process.exit(1);
  });
}

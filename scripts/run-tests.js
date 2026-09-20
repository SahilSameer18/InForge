import { performance } from "node:perf_hooks";
import prisma from "../server/src/lib/prisma.js";

// Phase 1 Test Suites Registry
const PHASE_1_TESTS = [
  { id: "1.3", name: "AES-256-GCM Crypto Vault", path: "./tests/phase1/test-1.3-crypto.js" },
  { id: "1.4", name: "Google OAuth 2.0 & Session Management", path: "./tests/phase1/test-1.4-auth.js" },
  { id: "1.5", name: "Gmail API Service & Token Refresh", path: "./tests/phase1/test-1.5-gmail.js" },
  { id: "1.6", name: "Gmail Delta Sync Engine & History Cursor", path: "./tests/phase1/test-1.6-sync.js" },
  { id: "1.7", name: "Tier-1 Deterministic Classifier Engine", path: "./tests/phase1/test-1.7-classifier.js" },
  { id: "1.8", name: "Emails API Endpoints & Live Body Proxy", path: "./tests/phase1/test-1.8-emails.js" },
  { id: "1.9", name: "Client Foundation & 'The Forge' Theme", path: "./tests/phase1/test-1.9-theme.js" },
  { id: "1.10", name: "Authenticated Shell, Session & Route Protection", path: "./tests/phase1/test-1.10-shell.js" },
  { id: "1.11", name: "Responsive Grid Rows & Dual-Layout Skeletons", path: "./tests/phase1/test-1.11-inbox.js" },
  { id: "1.12", name: "Adaptive Detail Drawer & Live Sync Trigger", path: "./tests/phase1/test-1.12-drawer.js" },
  { id: "1.13", name: "Public Marketing Zone & Auth Entry", path: "./tests/phase1/test-1.13-public.js" },
  { id: "1.14", name: "Onboarding, Error & Reconnect States", path: "./tests/phase1/test-1.14-states.js" },
  { id: "hardening", name: "Post-1.14 Hardening & Accounts CRUD", path: "./tests/phase1/test-hardening.js" },
];

async function main() {
  const args = process.argv.slice(2);
  let targetPhase = null;
  let targetTest = null;

  for (const arg of args) {
    if (arg.startsWith("--phase=")) {
      targetPhase = arg.split("=")[1];
    } else if (arg.startsWith("-p=")) {
      targetPhase = arg.split("=")[1];
    } else if (arg.startsWith("--test=")) {
      targetTest = arg.split("=")[1];
    } else if (arg.startsWith("-t=")) {
      targetTest = arg.split("=")[1];
    }
  }

  let selectedTests = [];

  if (targetTest) {
    selectedTests = PHASE_1_TESTS.filter((t) => t.id === targetTest || t.path.includes(targetTest));
    if (selectedTests.length === 0) {
      console.error(`❌ No test found matching identifier: "${targetTest}"`);
      process.exit(1);
    }
  } else if (targetPhase === "1" || !targetPhase) {
    selectedTests = [...PHASE_1_TESTS];
  } else {
    console.error(`❌ Phase "${targetPhase}" has no registered test suites yet.`);
    process.exit(1);
  }

  console.log("\n==================================================================");
  console.log(`        INFORGE AUTOMATED TEST HARNESS (${selectedTests.length} SUITES)`);
  console.log("==================================================================\n");

  let passedCount = 0;
  let failedCount = 0;
  const startTime = performance.now();

  for (const suite of selectedTests) {
    const suiteStart = performance.now();
    try {
      const module = await import(suite.path);
      if (typeof module.run === "function") {
        await module.run();
      }
      const suiteDuration = ((performance.now() - suiteStart) / 1000).toFixed(2);
      console.log(`\u2705 Suite ${suite.id} (${suite.name}) completed in ${suiteDuration}s`);
      passedCount++;
    } catch (err) {
      const suiteDuration = ((performance.now() - suiteStart) / 1000).toFixed(2);
      console.error(`\u274c Suite ${suite.id} (${suite.name}) FAILED in ${suiteDuration}s:`, err);
      failedCount++;
    }
    console.log("------------------------------------------------------------------");
  }

  const totalDuration = ((performance.now() - startTime) / 1000).toFixed(2);
  console.log(`\nTEST SUMMARY: ${passedCount} passed, ${failedCount} failed (${totalDuration}s total)`);

  await prisma.$disconnect();

  if (failedCount > 0) {
    process.exit(1);
  } else {
    console.log("All test suites passed with zero discrepancies! \u2705\n");
    process.exit(0);
  }
}

main().catch((err) => {
  console.error("Fatal Test Runner Error:", err);
  process.exit(1);
});

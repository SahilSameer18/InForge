import { performance } from "node:perf_hooks";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Isolate BullMQ queues for automated testing to prevent polluting production worker queues
process.env.BULLMQ_PREFIX = "bull-test";

import prisma from "../server/src/lib/prisma.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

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

// Phase 2 Test Suites Registry
const PHASE_2_TESTS = [
  { id: "2.1", name: "Gemini AI Service & Structured Output Validator", path: "./tests/phase2/test-2.1-gemini.js" },
  { id: "2.2", name: "Deterministic Safety Engine Core & Invariants", path: "./tests/phase2/test-2.2-safety.js" },
  { id: "2.3", name: "Action Execution Service & 1-Click Rollback", path: "./tests/phase2/test-2.3-actions.js" },
  { id: "2.4", name: "Recommendations, Safety Policy & Audit REST APIs", path: "./tests/phase2/test-2.4-api.js" },
  { id: "2.5", name: "Recommendations Hub & AI Triage Cards", path: "./tests/phase2/test-2.5-triage.js" },
  { id: "2.6", name: "Clean Center with Dry-Run Impact Modal", path: "./tests/phase2/test-2.6-clean-center.js" },
  { id: "2.7", name: "Safety Center Policy Management & Controls", path: "./tests/phase2/test-2.7-safety-center.js" },
  { id: "2.8", name: "Action History Timeline, 1-Click Undo & Adversarial Suite", path: "./tests/phase2/test-2.8-audit-undo.js" },
];

// Phase 3 Test Suites Registry
const PHASE_3_TESTS = [
  { id: "3.1", name: "Redis Infrastructure & Circuit Breaker", path: "./tests/phase3/test-3.1-redis.js" },
  { id: "3.2", name: "BullMQ Queue Scaffold & Multi-Worker Architecture", path: "./tests/phase3/test-3.2-queues.js" },
  { id: "3.3", name: "Async Delta Sync Pipeline & Per-Account Concurrency", path: "./tests/phase3/test-3.3-async-sync.js" },
  { id: "3.4", name: "Async Tier-2 AI Classification & Rate Management", path: "./tests/phase3/test-3.4-async-classify.js" },
  { id: "3.5", name: "Actions Queue, Idempotency & Reversible Execution", path: "./tests/phase3/test-3.5-async-actions.js" },
  { id: "3.6", name: "Reliability: Bounded Jitter Backoff & DLQ", path: "./tests/phase3/test-3.6-retry-dlq.js" },
  { id: "3.7", name: "Pub/Sub Real-Time Push Webhook & Fast ACK", path: "./tests/phase3/test-3.7-pubsub.js" },
  { id: "3.8", name: "Watch Maintenance, Unsubscribe & Phase 3 Adversarial Suite", path: "./tests/phase3/test-3.8-maintenance-suite.js" },
  { id: "3.9", name: "Production Hardening: Real-Queue Retry, SSRF, AuthZ & Crash Recovery", path: "./tests/phase3/test-3.9-hardening.js" },
];

// Phase 4 Test Suites Registry
const PHASE_4_TESTS = [
  { id: "4.1", name: "Database Schema Expansion, Models & Data Access Layer", path: "./tests/phase4/test-4.1-schema-data.js" },
  { id: "4.2", name: "Reply Radar Detection Engine & AI Draft Generator", path: "./tests/phase4/test-4.2-reply-radar.js" },
  { id: "4.3", name: "Bounded EMA Sender Trust Scoring Engine (Advisory)", path: "./tests/phase4/test-4.3-trust-scoring.js" },
  { id: "4.4", name: "Inbox Health Analytics Engine & Weekly Report Aggregator", path: "./tests/phase4/test-4.4-analytics.js" },
  { id: "4.4h", name: "Phase 4.1-4.4 Hardening: Real Sync, Workers, Queues & DB Integrity", path: "./tests/phase4/test-4.4h-hardening.js" },
  { id: "4.4v", name: "Live-audit fixes: labels, ingest filter, entities, classifier, approve, API hardening", path: "./tests/phase4/test-4.4v-audit-fixes.js" },
  { id: "4.4c", name: "Client audit guarantees: no sparkles, min text size, honest copy, titles, deploy headers", path: "./tests/phase4/test-4.4c-client-audit.js" },
  { id: "4.7", name: "Hardening & chaos: Origin check, rate limits, zero-persistence audit, concurrency and Gmail-outage chaos", path: "./tests/phase4/test-4.7-hardening-chaos.js" },
  { id: "4.5", name: "Frontend Reply Radar Studio & AI Draft Composer UI", path: "./tests/phase4/test-4.5-reply-ui.js" },
  { id: "4.6", name: "Frontend Analytics Dashboard & Sender Memory Management UI", path: "./tests/phase4/test-4.6-analytics-ui.js" },
  { id: "4.7", name: "Full Security Hardening, Zero-Persistence Audit & Chaos Regression", path: "./tests/phase4/test-4.7-hardening-chaos.js" },
  { id: "4.8", name: "Production Deployment Verification, Documentation & Portfolio Launch", path: "./tests/phase4/test-4.8-launch-verify.js" },
];

const ALL_TESTS = [...PHASE_1_TESTS, ...PHASE_2_TESTS, ...PHASE_3_TESTS, ...PHASE_4_TESTS];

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
    selectedTests = ALL_TESTS.filter((t) => t.id === targetTest || t.path.includes(targetTest));
    if (selectedTests.length === 0) {
      console.error(`❌ No test found matching identifier: "${targetTest}"`);
      process.exit(1);
    }
  } else if (targetPhase === "1") {
    selectedTests = [...PHASE_1_TESTS];
  } else if (targetPhase === "2") {
    selectedTests = [...PHASE_2_TESTS];
  } else if (targetPhase === "3") {
    selectedTests = [...PHASE_3_TESTS];
  } else if (targetPhase === "4") {
    selectedTests = [...PHASE_4_TESTS];
  } else if (!targetPhase || targetPhase === "all") {
    selectedTests = [...ALL_TESTS];
  } else {
    console.error(`❌ Phase "${targetPhase}" has no registered test suites yet.`);
    process.exit(1);
  }

  // When running by phase or all, only execute test files that exist on disk
  if (!targetTest) {
    selectedTests = selectedTests.filter((t) => fs.existsSync(path.resolve(__dirname, t.path)));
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
    process.exitCode = 1;
  } else {
    console.log("All test suites passed with zero discrepancies! \u2705\n");
    process.exitCode = 0;
  }

  setTimeout(() => process.exit(process.exitCode || 0), 200).unref();
}

main().catch((err) => {
  console.error("Fatal Test Runner Error:", err);
  process.exit(1);
});

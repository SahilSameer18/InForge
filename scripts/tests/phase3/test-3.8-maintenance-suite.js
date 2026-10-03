import assert from "node:assert/strict";
import prisma from "../../../server/src/lib/prisma.js";
import env from "../../../server/src/config/env.js";
import { startTestServer, createSessionCookie } from "../helpers/http-client.js";
import { createTestUserWithAccount, cleanupTestEntities } from "../helpers/db-fixtures.js";
import { getRedisClient } from "../../../server/src/config/redis.js";
import { getMaintenanceQueue, getUnsubscribeQueue, getSyncQueue } from "../../../server/src/services/queue.service.js";
import {
  renewWatchLease,
  scanAndRenewExpiringWatches,
  scheduleDailyMaintenanceJob,
  setWatchRequesterOverride,
} from "../../../server/src/services/maintenance.service.js";
import {
  parseListUnsubscribeHeader,
  createUnsubscribeRequest,
  executeUnsubscription,
  setExecuteRequesterOverride,
  setHeaderFetcherOverride,
} from "../../../server/src/services/unsubscribe.service.js";
import { shutdownWorkers } from "../../../server/src/workers/index.js";
import { isTransientError, calculateBackoffWithJitter, bullmqBackoffStrategy } from "../../../server/src/utils/retryStrategy.js";
import { withRedisFallback } from "../../../server/src/utils/circuitBreaker.js";

export async function run() {
  console.log("--- Running Test 3.8: Watch Lease Maintenance, Confirmed Unsubscribe Assistant & Full Phase 3 Regression Suite ---");

  let testServer = null;
  let user = null;
  let account = null;
  const createdUserIds = [];
  const originalToken = process.env.PUBSUB_VERIFICATION_TOKEN;
  process.env.PUBSUB_VERIFICATION_TOKEN = "inforge_test_pubsub_secret_38_abcdef";
  const createdAccountIds = [];

  try {
    testServer = await startTestServer();
    const { baseUrl } = testServer;

    const fixture = await createTestUserWithAccount({
      prefix: "maint_user",
      status: "CONNECTED",
      historyId: "8000",
    });
    user = fixture.user;
    account = fixture.account;
    createdUserIds.push(user.id);
    createdAccountIds.push(account.id);

    const sessionCookie = createSessionCookie({
      userId: user.id,
      email: user.email,
      activeAccountId: account.id,
    });

    // =========================================================================
    // 1. WATCH LEASE RENEWAL & EXPIRATION SCANNING
    // =========================================================================
    console.log("  [1/8] Verifying proactive Gmail watch lease renewal and batch expiration scan...");

    // Create a secondary account with lease expiring in 12 hours (<= 2 days)
    const expiringFixture = await createTestUserWithAccount({
      prefix: "expiring_user",
      status: "CONNECTED",
      historyId: "9000",
    });
    createdUserIds.push(expiringFixture.user.id);
    createdAccountIds.push(expiringFixture.account.id);

    const expiringDate = new Date(Date.now() + 12 * 60 * 60 * 1000); // 12 hours from now
    await prisma.emailAccount.update({
      where: { id: expiringFixture.account.id },
      data: { watchExpiration: expiringDate },
    });

    // Create a tertiary account with lease expiring in 5 days (> 2 days threshold)
    const freshFixture = await createTestUserWithAccount({
      prefix: "fresh_user",
      status: "CONNECTED",
      historyId: "9100",
    });
    createdUserIds.push(freshFixture.user.id);
    createdAccountIds.push(freshFixture.account.id);

    const freshDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000); // 5 days from now
    await prisma.emailAccount.update({
      where: { id: freshFixture.account.id },
      data: { watchExpiration: freshDate },
    });

    // Mock watch renewal requester hook
    const newExpirationMs = Date.now() + 7 * 24 * 60 * 60 * 1000;
    setWatchRequesterOverride(async (acc) => {
      return {
        expiration: String(newExpirationMs),
        historyId: "99999",
      };
    });

    // Execute scan with 2-day threshold
    // Scope the scan to this suite's fixtures: the database is shared, so an unscoped scan would
    // rewrite watch state on every unrelated account.
    const scanResult = await scanAndRenewExpiringWatches(2, {
      accountIds: [expiringFixture.account.id, freshFixture.account.id],
    });
    assert.strictEqual(scanResult.scanned, 1, "Only the account expiring within 2 days must be selected");
    assert.strictEqual(scanResult.renewedCount, 1, "Must successfully renew expiring account");

    // Verify database was updated for the expiring account
    const updatedExpiringAccount = await prisma.emailAccount.findUnique({
      where: { id: expiringFixture.account.id },
    });
    assert.strictEqual(
      updatedExpiringAccount.watchExpiration.getTime(),
      newExpirationMs,
      "Watch expiration must be updated to new lease expiration"
    );
    assert.strictEqual(
      updatedExpiringAccount.historyId,
      "9000",
      "Watch renewal must NEVER touch the delta-sync cursor (it would skip unsynced mail)"
    );

    // Verify the fresh account (> 2 days) was untouched
    const untouchedFreshAccount = await prisma.emailAccount.findUnique({
      where: { id: freshFixture.account.id },
    });
    assert.strictEqual(
      untouchedFreshAccount.watchExpiration.getTime(),
      freshDate.getTime(),
      "Fresh account watch expiration must NOT be modified"
    );

    // Test direct single account renewal
    const singleRenewResult = await renewWatchLease(account.id);
    assert.strictEqual(singleRenewResult.renewed, true, "Single account lease renewal must succeed");
    const afterSingle = await prisma.emailAccount.findUnique({ where: { id: account.id } });
    assert.strictEqual(afterSingle.historyId, "8000", "Single-account renewal must preserve the sync cursor");

    // Test repeatable daily maintenance job scheduling
    const maintQueue = getMaintenanceQueue();
    if (maintQueue) {
      const scheduledJob = await scheduleDailyMaintenanceJob();
      assert.ok(scheduledJob, "Daily maintenance job must be added to maintenanceQueue");
    }

    setWatchRequesterOverride(null);
    console.log("  [1/8] Proactive watch lease renewal & expiration scanning: PASSED");

    // =========================================================================
    // 2. RFC 2369 & RFC 8058 HEADER PARSING ALGORITHM
    // =========================================================================
    console.log("  [2/8] Validating RFC 2369 & RFC 8058 List-Unsubscribe parsing...");

    // Test case A: Mailto only with subject query
    const mailtoHeader = "<mailto:unsub-user@newsletter.com?subject=unsubscribe_me>";
    const parsedA = parseListUnsubscribeHeader(mailtoHeader);
    assert.strictEqual(parsedA.hasUnsubscribe, true);
    assert.strictEqual(parsedA.isOneClick, false);
    assert.strictEqual(parsedA.preferredMechanism, "MAILTO");
    assert.strictEqual(parsedA.mailto?.recipient, "unsub-user@newsletter.com");
    assert.strictEqual(parsedA.mailto?.subject, "unsubscribe_me");

    // Test case B: Dual mailto and HTTPS link
    const dualHeader = "<mailto:unsub@domain.com>, <https://domain.com/unsub?token=secret123>";
    const parsedB = parseListUnsubscribeHeader(dualHeader);
    assert.strictEqual(parsedB.hasUnsubscribe, true);
    assert.strictEqual(parsedB.isOneClick, false);
    assert.strictEqual(parsedB.preferredMechanism, "HEADER_LINK");
    assert.strictEqual(parsedB.httpUrl, "https://domain.com/unsub?token=secret123");
    assert.strictEqual(parsedB.mailto?.recipient, "unsub@domain.com");

    // Test case C: RFC 8058 One-Click Unsubscribe
    const oneClickPostHeader = "List-Unsubscribe=One-Click";
    const parsedC = parseListUnsubscribeHeader(dualHeader, oneClickPostHeader);
    assert.strictEqual(parsedC.hasUnsubscribe, true);
    assert.strictEqual(parsedC.isOneClick, true, "Must detect RFC 8058 One-Click support");
    assert.strictEqual(parsedC.preferredMechanism, "HEADER_LINK");

    // Test case D: Defensive handling of empty / null / malformed headers
    const emptyParsed = parseListUnsubscribeHeader(null);
    assert.strictEqual(emptyParsed.hasUnsubscribe, false);
    assert.strictEqual(emptyParsed.httpUrl, null);
    assert.strictEqual(emptyParsed.mailto, null);

    const malformedParsed = parseListUnsubscribeHeader("random string without protocols");
    assert.strictEqual(malformedParsed.hasUnsubscribe, false);

    console.log("  [2/8] RFC 2369 & RFC 8058 Header Parsing: PASSED");

    // =========================================================================
    // 3. CONFIRMED UNSUBSCRIBE SERVICE LIFECYCLE & AUDIT TRAIL
    // =========================================================================
    console.log("  [3/8] Verifying confirmed unsubscribe lifecycle, database state & audit trail...");

    // Create a mock email record in Neon DB
    const testEmailId = `msg_unsub_${Date.now()}`;
    await prisma.emailRecord.create({
      data: {
        id: testEmailId,
        accountId: account.id,
        threadId: `thread_${testEmailId}`,
        sender: "Marketing Newsletter <news@marketing.org>",
        senderDomain: "marketing.org",
        subject: "Weekly Product Digest #42",
        snippet: "Here is your weekly update...",
        receivedAt: new Date(),
        labels: ["INBOX", "CATEGORY_PROMOTIONS"],
        hasUnsubscribe: true,
        category: "NEWSLETTER",
      },
    });

    // Live Gmail header fetch is replaced by a deterministic fixture (fixture tokens are not real).
    setHeaderFetcherOverride(async () => ({
      listUnsubscribe: "<https://marketing.org/unsub?token=secret123>, <mailto:unsub@marketing.org>",
      listUnsubscribePost: "List-Unsubscribe=One-Click",
    }));

    // Create unsubscribe request
    const unsubCreation = await createUnsubscribeRequest(testEmailId, user.id, "HEADER_LINK");
    assert.ok(unsubCreation.request, "Must create an UnsubscribeRequest");
    assert.strictEqual(unsubCreation.request.status, "CONFIRMED", "Initial status must be CONFIRMED");
    assert.strictEqual(unsubCreation.request.mechanism, "HEADER_LINK");

    // Mock execute requester hook
    let executedHookCalled = false;
    setExecuteRequesterOverride(async ({ request, email }) => {
      executedHookCalled = true;
      assert.strictEqual(email.id, testEmailId);
    });

    // Execute unsubscription
    const execResult = await executeUnsubscription(unsubCreation.request.id);
    assert.strictEqual(execResult.success, true);
    assert.strictEqual(executedHookCalled, true, "Execute requester hook must be triggered");

    // Verify Neon DB record updated to EXECUTED
    const finalUnsubRecord = await prisma.unsubscribeRequest.findUnique({
      where: { id: unsubCreation.request.id },
    });
    assert.strictEqual(finalUnsubRecord.status, "EXECUTED", "Status must advance to EXECUTED");
    assert.ok(finalUnsubRecord.executedAt, "ExecutedAt timestamp must be recorded");

    // Verify immutable AuditLog created
    const auditRecord = await prisma.auditLog.findFirst({
      where: {
        userId: user.id,
        actionType: "UNSUBSCRIBE",
      },
    });
    assert.ok(auditRecord, "Must create an AuditLog entry with actionType UNSUBSCRIBE");
    assert.ok(auditRecord.targetEmailIds.includes(testEmailId), "AuditLog must reference emailId");

    // Test idempotency: executing again returns safe alreadyExecuted
    const duplicateExecResult = await executeUnsubscription(unsubCreation.request.id);
    assert.strictEqual(duplicateExecResult.alreadyExecuted, true, "Duplicate execution must be an idempotent no-op");

    setExecuteRequesterOverride(null);
    console.log("  [3/8] Confirmed unsubscribe lifecycle & audit trail: PASSED");

    // =========================================================================
    // 4. REST ENDPOINTS FOR CONFIRMED UNSUBSCRIBE
    // =========================================================================
    console.log("  [4/8] Testing /api/unsubscribe REST endpoints (options, confirm, status)...");

    // GET /api/unsubscribe/:emailId/options
    const optionsRes = await fetch(`${baseUrl}/api/unsubscribe/${testEmailId}/options`, {
      headers: { Cookie: sessionCookie },
    });
    assert.strictEqual(optionsRes.status, 200, "Options endpoint must return HTTP 200");
    const optionsJson = await optionsRes.json();
    assert.strictEqual(optionsJson.success, true);
    assert.strictEqual(optionsJson.data.emailId, testEmailId);
    assert.strictEqual(optionsJson.data.hasUnsubscribe, true);
    assert.strictEqual(optionsJson.data.options.httpHost, "marketing.org", "Only the host is exposed to the client");
    assert.ok(!JSON.stringify(optionsJson).includes("secret123"), "Tokenised unsubscribe URL must never be returned");

    // POST /api/unsubscribe/:emailId/confirm
    const confirmRes = await fetch(`${baseUrl}/api/unsubscribe/${testEmailId}/confirm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: sessionCookie,
      },
      body: JSON.stringify({ mechanism: "HEADER_LINK" }),
    });
    // The lifecycle step above already executed this email, so confirming again is an idempotent no-op.
    assert.strictEqual(confirmRes.status, 200, "Re-confirming an executed unsubscribe must be an idempotent HTTP 200");
    const confirmJson = await confirmRes.json();
    assert.strictEqual(confirmJson.success, true);
    assert.strictEqual(confirmJson.data.status, "EXECUTED");
    assert.strictEqual(confirmJson.data.alreadyExecuted, true);

    // Unsupported / unavailable mechanisms are rejected, not silently "executed"
    const badMechRes = await fetch(`${baseUrl}/api/unsubscribe/${testEmailId}/confirm`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ mechanism: "DROP TABLE" }),
    });
    assert.strictEqual(badMechRes.status, 400, "Unknown mechanism must be rejected with 400");

    // GET /api/unsubscribe/:emailId/status
    const statusRes = await fetch(`${baseUrl}/api/unsubscribe/${testEmailId}/status`, {
      headers: { Cookie: sessionCookie },
    });
    assert.strictEqual(statusRes.status, 200, "Status endpoint must return HTTP 200");
    const statusJson = await statusRes.json();
    assert.strictEqual(statusJson.success, true);
    assert.strictEqual(statusJson.data.hasRequest, true);

    console.log("  [4/8] REST endpoints for unsubscribe: PASSED");

    // =========================================================================
    // 5. ADVERSARIAL TEST 1: SIMULTANEOUS DUPLICATE PUBSUB PUSHES
    // =========================================================================
    console.log("  [5/8] Adversarial Test 1: Testing 5 simultaneous duplicate Pub/Sub pushes...");

    const pushSecret = process.env.PUBSUB_VERIFICATION_TOKEN;
    const sharedMessageId = `adv_msg_${Date.now()}`;
    const sharedHistoryId = "88888";

    const pubsubPayload = {
      message: {
        data: Buffer.from(JSON.stringify({ emailAddress: user.email, historyId: sharedHistoryId })).toString("base64"),
        messageId: sharedMessageId,
        publishTime: new Date().toISOString(),
      },
      subscription: "projects/inforge-508815/subscriptions/gmail-updates-sub",
    };

    // Dispatch 5 concurrent webhook calls with identical payload
    const pushRequests = Array.from({ length: 5 }, () =>
      fetch(`${baseUrl}/api/webhooks/gmail/pubsub?token=${pushSecret}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(pubsubPayload),
      }).then(async (res) => ({ status: res.status, body: await res.json() }))
    );

    const pushResponses = await Promise.all(pushRequests);

    // All 5 must succeed without error
    for (const r of pushResponses) {
      assert.ok(r.status === 200 || r.status === 202, `Unexpected status code: ${r.status}`);
      assert.strictEqual(r.body.success, true);
    }

    // Exactly 1 must be HTTP 202 Accepted (first seen), and 4 must be duplicate suppressed (HTTP 200)
    const enqueuedCount = pushResponses.filter((r) => r.status === 202).length;
    const duplicateCount = pushResponses.filter((r) => r.status === 200 && r.body.data.duplicate === true).length;

    assert.strictEqual(enqueuedCount, 1, "Exactly 1 simultaneous push must be accepted and enqueued");
    assert.strictEqual(duplicateCount, 4, "Remaining 4 simultaneous pushes must be suppressed as duplicates");
    console.log("  [5/8] Adversarial Test 1 (Simultaneous duplicate pushes -> 1 sync): PASSED");

    // =========================================================================
    // 6. ADVERSARIAL TEST 2: WORKER CRASH / TRANSACTIONAL STATE PRESERVATION
    // =========================================================================
    console.log("  [6/8] Adversarial Test 2: Verifying worker crash failure handling & transactional integrity...");

    const crashEmailId = `msg_unsub_crash_${Date.now()}`;
    await prisma.emailRecord.create({
      data: {
        id: crashEmailId,
        accountId: account.id,
        threadId: `thread_${crashEmailId}`,
        sender: "Crash Test <crash@marketing.org>",
        senderDomain: "marketing.org",
        subject: "Crash scenario",
        snippet: "...",
        receivedAt: new Date(),
        labels: ["INBOX"],
        hasUnsubscribe: true,
        category: "NEWSLETTER",
      },
    });
    const crashRequestId = `req_crash_${Date.now()}`;
    await prisma.unsubscribeRequest.create({
      data: {
        id: crashRequestId,
        emailId: crashEmailId,
        mechanism: "HEADER_LINK",
        status: "CONFIRMED",
      },
    });

    // Simulate an unhandled network crash during execution
    setExecuteRequesterOverride(async () => {
      throw new Error("Simulated worker process crash / network drop");
    });

    await assert.rejects(
      async () => {
        await executeUnsubscription(crashRequestId);
      },
      /Simulated worker process crash/
    );

    // Verify status was safely marked as FAILED rather than hanging in CONFIRMED
    const crashedRecord = await prisma.unsubscribeRequest.findUnique({
      where: { id: crashRequestId },
    });
    assert.strictEqual(crashedRecord.status, "FAILED", "Crashed request must transition to FAILED");

    setExecuteRequesterOverride(null);
    console.log("  [6/8] Adversarial Test 2 (Worker crash preserves state): PASSED");

    // =========================================================================
    // 7. ADVERSARIAL TEST 3: SIMULATED REDIS OUTAGE GRACEFUL DEGRADATION
    // =========================================================================
    console.log("  [7/8] Adversarial Test 3: Verifying Redis circuit breaker & PostgreSQL read durability...");

    // Simulate Redis failure using withRedisFallback
    let fallbackTriggered = false;
    const fallbackResult = await withRedisFallback(
      async () => {
        const error = new Error("Connection lost - Redis unreachable");
        error.name = "MaxRetriesPerRequestError";
        throw error;
      },
      () => {
        fallbackTriggered = true;
        return { degraded: true, source: "postgres_fallback" };
      },
      500
    );

    assert.strictEqual(fallbackTriggered, true, "Circuit breaker fallback must trigger on Redis error");
    assert.strictEqual(fallbackResult.degraded, true);

    // Verify PostgreSQL reads continue uninterrupted even during Redis faults
    const directDbRead = await prisma.emailRecord.findUnique({
      where: { id: testEmailId },
    });
    assert.ok(directDbRead, "PostgreSQL reads must execute cleanly during queue layer degradation");
    assert.strictEqual(directDbRead.id, testEmailId);

    console.log("  [7/8] Adversarial Test 3 (Redis outage graceful degradation): PASSED");

    // =========================================================================
    // 8. ADVERSARIAL TEST 4: SAFETY ENGINE DENY FAIL-FAST INVARIANT
    // =========================================================================
    console.log("  [8/8] Adversarial Test 4: Verifying Safety Engine DENY fail-fast & BullMQ non-retry...");

    const permanentDenyError = new Error("SafetyEngine: DENY — Action violates safety invariant for financial emails");
    permanentDenyError.name = "SafetyDenyError";

    const isTransient = isTransientError(permanentDenyError);
    assert.strictEqual(isTransient, false, "Safety Engine DENY must be classified as non-transient");

    // Verify BullMQ retry strategy aborts retry on permanent errors
    const mockBullmqJob = {
      attemptsMade: 1,
      opts: { attempts: 3 },
      failedReason: permanentDenyError.message,
    };

    const nextRetryDelay = bullmqBackoffStrategy(1, "custom", permanentDenyError, mockBullmqJob);
    assert.strictEqual(
      nextRetryDelay,
      -1,
      "BullMQ backoff strategy must return -1 to permanently abort retry on Safety DENY"
    );

    console.log("  [8/8] Adversarial Test 4 (Safety DENY fail-fast invariant): PASSED");

    console.log("\n==================================================================");
    console.log("  🎉 SUBPHASE 3.8 COMPLETE: ALL 8/8 ASSERTIONS PASSED 100% CLEAN");
    console.log("==================================================================\n");
  } finally {
    setWatchRequesterOverride(null);
    setExecuteRequesterOverride(null);
    setHeaderFetcherOverride(null);
    if (originalToken === undefined) {
      delete process.env.PUBSUB_VERIFICATION_TOKEN;
    } else {
      process.env.PUBSUB_VERIFICATION_TOKEN = originalToken;
    }

    if (testServer) {
      await testServer.close();
    }

    await cleanupTestEntities({
      userIds: createdUserIds,
      accountIds: createdAccountIds,
    });

    await shutdownWorkers("TEST_CLEANUP", 2000).catch(() => {});
  }
}

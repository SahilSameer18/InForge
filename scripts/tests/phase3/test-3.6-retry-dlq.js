import assert from "node:assert/strict";
import prisma from "../../../server/src/lib/prisma.js";
import { startTestServer, createSessionCookie } from "../helpers/http-client.js";
import { createTestUserWithAccount, cleanupTestEntities } from "../helpers/db-fixtures.js";
import { getRedisClient } from "../../../server/src/config/redis.js";
import { getActionsQueue, closeAllQueues } from "../../../server/src/services/queue.service.js";
import {
  isTransientError,
  isPermanentError,
  classifyError,
  calculateBackoffWithJitter,
  bullmqBackoffStrategy,
} from "../../../server/src/utils/retryStrategy.js";
import {
  recordDeadLetterJob,
  getFailedJobs,
  getFailedJobById,
  replayFailedJob,
  purgeFailedJob,
  getDLQSummary,
} from "../../../server/src/services/dlq.service.js";
import { shutdownWorkers } from "../../../server/src/workers/index.js";

export async function run() {
  console.log("--- Running Test 3.6: Reliability Engine: Bounded Exponential Backoff, Jitter & DLQ ---");

  let testServer = null;
  let user = null;
  let account = null;
  let outsider = null;
  let outsiderAccount = null;
  const originalAdminEmails = process.env.ADMIN_EMAILS;
  delete process.env.ADMIN_EMAILS; // start fail-closed: nobody is an admin

  try {
    testServer = await startTestServer();
    const { baseUrl } = testServer;

    const fixture = await createTestUserWithAccount({
      prefix: "retry_dlq_user",
      status: "CONNECTED",
    });
    user = fixture.user;
    account = fixture.account;

    const outsiderFixture = await createTestUserWithAccount({
      prefix: "retry_dlq_outsider",
      status: "CONNECTED",
    });
    outsider = outsiderFixture.user;
    outsiderAccount = outsiderFixture.account;

    const userCookie = createSessionCookie({
      userId: user.id,
      email: user.email,
      activeAccountId: account.id,
    });
    const outsiderCookie = createSessionCookie({
      userId: outsider.id,
      email: outsider.email,
      activeAccountId: outsiderAccount.id,
    });

    // =========================================================================
    // 0. AUTHORIZATION: /api/admin/queues is operator-only and fail-closed
    // =========================================================================
    const adminRoutes = [
      ["GET", "/api/admin/queues/failed"],
      ["GET", "/api/admin/queues/failed/summary"],
      ["GET", "/api/admin/queues/failed/maintenance/any-job"],
      ["POST", "/api/admin/queues/failed/maintenance/any-job/retry"],
      ["DELETE", "/api/admin/queues/failed/maintenance/any-job"],
    ];
    for (const [method, route] of adminRoutes) {
      // No allowlist configured at all -> even an authenticated user is rejected
      const unconfigured = await fetch(`${baseUrl}${route}`, { method, headers: { Cookie: userCookie } });
      assert.strictEqual(unconfigured.status, 403, `${method} ${route} must be 403 when ADMIN_EMAILS is unset`);
    }

    process.env.ADMIN_EMAILS = ` ${user.email.toUpperCase()} , someone-else@example.com `;
    for (const [method, route] of adminRoutes) {
      const forbidden = await fetch(`${baseUrl}${route}`, { method, headers: { Cookie: outsiderCookie } });
      assert.strictEqual(forbidden.status, 403, `${method} ${route} must be 403 for a non-admin user`);
    }
    const anonymous = await fetch(`${baseUrl}/api/admin/queues/failed/summary`);
    assert.strictEqual(anonymous.status, 401, "Unauthenticated callers must get 401");

    // Unknown queue names are rejected before any BullMQ queue / Redis connection is created
    const unknownQueue = await fetch(`${baseUrl}/api/admin/queues/failed/not-a-real-queue/job-1`, {
      headers: { Cookie: userCookie },
    });
    assert.strictEqual(unknownQueue.status, 400, "Unknown queue name must be rejected with 400");
    const unknownFilter = await fetch(`${baseUrl}/api/admin/queues/failed?queue=../../etc`, {
      headers: { Cookie: userCookie },
    });
    assert.strictEqual(unknownFilter.status, 400, "Unknown ?queue filter must be rejected with 400");
    console.log("  [0/7] Admin authorization (fail-closed allowlist, 403 for non-admin, 400 for unknown queue): PASSED");

    const redis = getRedisClient();

    // =========================================================================
    // 1. ERROR CLASSIFICATION ALGORITHM: TRANSIENT VS PERMANENT
    // =========================================================================
    // Transient errors
    const econnresetErr = new Error("read ECONNRESET");
    econnresetErr.code = "ECONNRESET";
    assert.strictEqual(isTransientError(econnresetErr), true);
    assert.strictEqual(classifyError(econnresetErr), "TRANSIENT");

    const rateLimit429 = new Error("Google API returned status 429: Too Many Requests");
    rateLimit429.status = 429;
    assert.strictEqual(isTransientError(rateLimit429), true);
    assert.strictEqual(classifyError(rateLimit429), "TRANSIENT");

    const highDemand503 = new Error("HTTP 503: Model is currently experiencing high demand.");
    highDemand503.statusCode = 503;
    assert.strictEqual(isTransientError(highDemand503), true);
    assert.strictEqual(classifyError(highDemand503), "TRANSIENT");

    const timeoutErr = new Error("Connection ETIMEDOUT 142.250.190.42:443");
    timeoutErr.code = "ETIMEDOUT";
    assert.strictEqual(isTransientError(timeoutErr), true);

    // Permanent errors
    const denyInvariantErr = new Error(
      "[ActionsWorker] Invariant Violation: ActionProposal prop-123 was vetoed by Safety Engine with decision DENY and cannot be executed."
    );
    assert.strictEqual(isPermanentError(denyInvariantErr), true);
    assert.strictEqual(classifyError(denyInvariantErr), "PERMANENT");

    const invalidGrantErr = new Error("invalid_grant: Token has been expired or revoked.");
    assert.strictEqual(isPermanentError(invalidGrantErr), true);
    assert.strictEqual(classifyError(invalidGrantErr), "PERMANENT");

    const zodErr = new Error("Validation error in response schema");
    zodErr.name = "ZodError";
    assert.strictEqual(isPermanentError(zodErr), true);
    assert.strictEqual(classifyError(zodErr), "PERMANENT");

    const prismaConstraintErr = new Error("Unique constraint failed on fields (emailId)");
    prismaConstraintErr.code = "P2002";
    assert.strictEqual(isPermanentError(prismaConstraintErr), true);
    assert.strictEqual(classifyError(prismaConstraintErr), "PERMANENT");

    console.log("  [1/7] Error classification algorithm (transient network vs permanent policy): PASSED");

    // =========================================================================
    // 2. BOUNDED DECORRELATED JITTER CALCULATION
    // =========================================================================
    const sampleAttempts = [0, 1, 2, 3];
    const delays = sampleAttempts.map((att) =>
      calculateBackoffWithJitter(att, { baseDelay: 1000, maxDelay: 30000, factor: 2 })
    );

    // Exponential progression check: later attempts should generally exceed earlier attempts
    assert.ok(
      delays[3] >= delays[0],
      `Attempt 3 delay (${delays[3]}ms) should exceed attempt 0 delay (${delays[0]}ms)`
    );

    // Collect 100 samples to verify bounded limits and non-zero jitter variance
    const samples = [];
    for (let i = 0; i < 100; i++) {
      const delay = calculateBackoffWithJitter(5, { baseDelay: 1000, maxDelay: 10000 });
      assert.ok(delay <= 10000, `Delay (${delay}ms) must not exceed maxDelay (10000ms)`);
      assert.ok(delay >= 500, `Delay (${delay}ms) must be at least baseDelay floor (500ms)`);
      samples.push(delay);
    }

    const uniqueSamples = new Set(samples);
    assert.ok(
      uniqueSamples.size > 20,
      `Jitter must produce non-deterministic randomized delays (got ${uniqueSamples.size} unique values out of 100)`
    );
    console.log("  [2/7] Bounded decorrelated jitter formula (clamped bounds & random variance): PASSED");

    // =========================================================================
    // 3. PERMANENT ERROR BULLMQ BACKOFF HOOK (IMMEDIATE ABORT VIA -1)
    // =========================================================================
    const abortResult = bullmqBackoffStrategy(1, "custom", denyInvariantErr);
    assert.strictEqual(
      abortResult,
      -1,
      "BullMQ backoff strategy must return -1 for permanent errors to abort retries immediately"
    );

    const retryResult = bullmqBackoffStrategy(1, "custom", rateLimit429);
    assert.ok(
      retryResult > 0,
      `BullMQ backoff strategy must return positive delay for transient errors, got ${retryResult}`
    );
    console.log("  [3/7] BullMQ backoff strategy: permanent errors abort with -1: PASSED");

    // =========================================================================
    // 4. DLQ CAPTURE & DIAGNOSTIC RECORD PERSISTENCE
    // =========================================================================
    // Must be a real queue name: the admin API refuses to touch unknown queues.
    const testQueueName = "maintenance";
    const testJobId = `job-test-dlq-${Date.now()}`;
    const testError = new Error("Simulated 3x transient network failure");

    const record = await recordDeadLetterJob(
      testQueueName,
      {
        id: testJobId,
        name: "syncBatch",
        data: { accountId: account.id, count: 50 },
        attemptsMade: 3,
      },
      testError
    );

    assert.strictEqual(record.id, testJobId);
    assert.strictEqual(record.queueName, testQueueName);
    assert.strictEqual(record.errorMessage, "Simulated 3x transient network failure");
    assert.strictEqual(record.status, "DEAD_LETTER");
    assert.strictEqual(record.attemptsMade, 3);

    // Verify retrieval from dlq.service
    const fetchedRecord = await getFailedJobById(testQueueName, testJobId);
    assert.ok(fetchedRecord, "getFailedJobById must retrieve the stored DLQ record");
    assert.strictEqual(fetchedRecord.id, testJobId);
    assert.strictEqual(fetchedRecord.failedReason, "Simulated 3x transient network failure");
    console.log("  [4/7] Dead-Letter Queue diagnostic capture & Redis persistence: PASSED");

    // =========================================================================
    // 5. ADMIN REST API: GET /api/admin/queues/failed & /summary
    // =========================================================================
    // Test summary endpoint
    const summaryRes = await fetch(`${baseUrl}/api/admin/queues/failed/summary`, {
      headers: { Cookie: userCookie },
    });
    assert.strictEqual(summaryRes.status, 200, "GET /api/admin/queues/failed/summary must return 200");
    const summaryBody = await summaryRes.json();
    assert.strictEqual(summaryBody.success, true);
    assert.ok(typeof summaryBody.data.totalFailed === "number");
    assert.ok(summaryBody.data.byQueue);

    // Test list endpoint
    const listRes = await fetch(`${baseUrl}/api/admin/queues/failed?limit=10`, {
      headers: { Cookie: userCookie },
    });
    assert.strictEqual(listRes.status, 200, "GET /api/admin/queues/failed must return 200");
    const listBody = await listRes.json();
    assert.strictEqual(listBody.success, true);
    assert.ok(Array.isArray(listBody.data.jobs));
    assert.ok(listBody.data.total >= 1);

    // Test detail endpoint
    const detailRes = await fetch(`${baseUrl}/api/admin/queues/failed/${testQueueName}/${testJobId}`, {
      headers: { Cookie: userCookie },
    });
    assert.strictEqual(detailRes.status, 200);
    const detailBody = await detailRes.json();
    assert.strictEqual(detailBody.success, true);
    assert.strictEqual(detailBody.data.id, testJobId);
    console.log("  [5/7] Admin DLQ REST API endpoints (summary, paginated list, details): PASSED");

    // =========================================================================
    // 6. ADMIN REST API: REPLAY FAILED JOB (POST /.../retry)
    // =========================================================================
    // Create a failed job in an active BullMQ queue for replay testing
    const actionsQueue = getActionsQueue();
    const mockReplayJobId = `job-replay-${Date.now()}`;

    // Record DLQ entry for replay
    await recordDeadLetterJob(
      "actions",
      {
        id: mockReplayJobId,
        name: "executeAction",
        data: { proposalId: "dummy-replay-proposal", actionType: "ARCHIVE", userId: user.id },
        attemptsMade: 3,
      },
      new Error("Simulated timeout before replay")
    );

    const retryRes = await fetch(`${baseUrl}/api/admin/queues/failed/actions/${mockReplayJobId}/retry`, {
      method: "POST",
      headers: { Cookie: userCookie },
    });
    assert.strictEqual(retryRes.status, 200, "POST /api/admin/queues/failed/:queue/:id/retry must return 200");
    const retryBody = await retryRes.json();
    assert.strictEqual(retryBody.success, true);
    assert.strictEqual(retryBody.data.status, "REPLAYED");
    assert.ok(retryBody.data.replayedJobId);
    console.log("  [6/7] Admin DLQ Replay endpoint re-queues job to origin queue: PASSED");

    // =========================================================================
    // 7. ADMIN REST API: PURGE DEAD JOB (DELETE /.../:queue/:id)
    // =========================================================================
    const purgeRes = await fetch(`${baseUrl}/api/admin/queues/failed/${testQueueName}/${testJobId}`, {
      method: "DELETE",
      headers: { Cookie: userCookie },
    });
    assert.strictEqual(purgeRes.status, 200, "DELETE /api/admin/queues/failed/:queue/:id must return 200");
    const purgeBody = await purgeRes.json();
    assert.strictEqual(purgeBody.success, true);
    assert.strictEqual(purgeBody.data.deleted, true);

    // Verify it is gone (returns 404)
    const afterPurgeRes = await fetch(`${baseUrl}/api/admin/queues/failed/${testQueueName}/${testJobId}`, {
      headers: { Cookie: userCookie },
    });
    assert.strictEqual(afterPurgeRes.status, 404, "Purged job must return 404 Not Found");
    console.log("  [7/7] Admin DLQ Purge endpoint permanently removes dead-lettered job: PASSED");

    console.log("--- Test 3.6 Completed: 7/7 Assertions Passed ---");
  } finally {
    await shutdownWorkers("TEST", 3000).catch(() => {});
    if (originalAdminEmails === undefined) {
      delete process.env.ADMIN_EMAILS;
    } else {
      process.env.ADMIN_EMAILS = originalAdminEmails;
    }
    const userIds = [user, outsider].filter(Boolean).map((u) => u.id);
    const accountIds = [account, outsiderAccount].filter(Boolean).map((a) => a.id);
    await cleanupTestEntities({ userIds, accountIds });
    if (testServer) {
      await testServer.close().catch(() => {});
    }
  }
}

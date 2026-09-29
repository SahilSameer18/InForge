import assert from "node:assert/strict";
import prisma from "../../../server/src/lib/prisma.js";
import { startTestServer, createSessionCookie } from "../helpers/http-client.js";
import { createTestUserWithAccount, cleanupTestEntities } from "../helpers/db-fixtures.js";
import { getRedisClient, closeRedis } from "../../../server/src/config/redis.js";
import { getSyncQueue, closeAllQueues } from "../../../server/src/services/queue.service.js";
import { enqueueSyncJob } from "../../../server/src/services/sync.service.js";
import {
  acquireSyncLock,
  releaseSyncLock,
  processSyncJob,
  startSyncWorker,
} from "../../../server/src/workers/sync.worker.js";
import { shutdownWorkers } from "../../../server/src/workers/index.js";

export async function run() {
  console.log("--- Running Test 3.3: Async Delta Sync Pipeline & Per-Account Concurrency Control ---");

  let testServer = null;
  let userAlice = null;
  let accountAlice = null;
  let userBob = null;
  let accountBob = null;
  let activeWorker = null;

  try {
    testServer = await startTestServer();
    const { baseUrl } = testServer;

    const aliceFixture = await createTestUserWithAccount({
      prefix: "async_sync_alice",
      status: "CONNECTED",
      historyId: "2000",
    });
    userAlice = aliceFixture.user;
    accountAlice = aliceFixture.account;

    const bobFixture = await createTestUserWithAccount({
      prefix: "async_sync_bob",
      status: "DISCONNECTED",
      historyId: "2000",
    });
    userBob = bobFixture.user;
    accountBob = bobFixture.account;

    const aliceCookie = createSessionCookie({
      userId: userAlice.id,
      email: userAlice.email,
      activeAccountId: accountAlice.id,
    });

    const bobCookie = createSessionCookie({
      userId: userBob.id,
      email: userBob.email,
      activeAccountId: accountBob.id,
    });

    const redisClient = getRedisClient();

    // =========================================================================
    // 1. REDIS DISTRIBUTED MUTEX: ACQUISITION, EXCLUSION & ATOMIC LUA RELEASE
    // =========================================================================
    const testAccountId = `test_account_${Date.now()}`;
    const token1 = await acquireSyncLock(redisClient, testAccountId, 60);
    assert.ok(token1, "Lock acquisition must succeed and return a token string");
    assert.strictEqual(typeof token1, "string", "Token must be a string");

    // Second acquisition attempt while locked must fail (return null)
    const token2 = await acquireSyncLock(redisClient, testAccountId, 60);
    assert.strictEqual(token2, null, "Second lock acquisition must return null (mutual exclusion)");

    // Attempt release with wrong token must fail
    const wrongRelease = await releaseSyncLock(redisClient, testAccountId, "invalid-token");
    assert.strictEqual(wrongRelease, false, "Releasing with invalid token must return false");

    // Release with correct token must succeed
    const validRelease = await releaseSyncLock(redisClient, testAccountId, token1);
    assert.strictEqual(validRelease, true, "Releasing with correct token must return true");

    // Lock key must no longer exist in Redis
    const lockVal = await redisClient.get(`lock:sync:account:${testAccountId}`);
    assert.strictEqual(lockVal, null, "Lock key must be deleted in Redis after release");
    console.log("  [1/7] Distributed Mutex: Acquisition, mutual exclusion & atomic Lua release: PASSED");

    // =========================================================================
    // 2. STALE MUTEX LOCK TTL AUTO-EXPIRATION
    // =========================================================================
    const staleAccountId = `stale_account_${Date.now()}`;
    const shortToken = await acquireSyncLock(redisClient, staleAccountId, 1); // 1 second TTL
    assert.ok(shortToken, "Initial short-lived lock acquired");

    // Wait 1.1s for TTL expiration
    await new Promise((r) => setTimeout(r, 1100));

    // Re-acquire lock: must succeed because prior lock auto-expired
    const reacquiredToken = await acquireSyncLock(redisClient, staleAccountId, 60);
    assert.ok(reacquiredToken, "Lock must auto-expire and allow re-acquisition after TTL");
    await releaseSyncLock(redisClient, staleAccountId, reacquiredToken);
    console.log("  [2/7] Stale mutex lock TTL auto-expiration: PASSED");

    // =========================================================================
    // 3. ENQUEUE SYNC JOB: BULLMQ CONTRACT & METADATA
    // =========================================================================
    const enqueueRes = await enqueueSyncJob({
      accountId: accountAlice.id,
      userId: userAlice.id,
      syncType: "MANUAL",
    });

    assert.strictEqual(enqueueRes.accountId, accountAlice.id);
    assert.strictEqual(enqueueRes.status, "ENQUEUED");
    assert.ok(enqueueRes.jobId, "enqueueSyncJob must return a valid BullMQ jobId");

    const syncQueue = getSyncQueue();
    const queuedJob = await syncQueue.getJob(enqueueRes.jobId);
    assert.ok(queuedJob, "Job must exist in BullMQ sync queue");
    assert.strictEqual(queuedJob.data.accountId, accountAlice.id);
    assert.strictEqual(queuedJob.data.userId, userAlice.id);
    assert.strictEqual(queuedJob.data.syncType, "MANUAL");
    console.log("  [3/7] enqueueSyncJob: BullMQ job contract & metadata persistence: PASSED");

    // =========================================================================
    // 4. REST API: POST /api/sync/manual FAST HTTP 202 ACCEPTED RESPONSE
    // =========================================================================
    const tStart = Date.now();
    const manualSyncRes = await fetch(`${baseUrl}/api/sync/manual`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: aliceCookie,
      },
      body: JSON.stringify({ accountId: accountAlice.id }),
    });
    const latencyMs = Date.now() - tStart;

    assert.strictEqual(manualSyncRes.status, 202, "Manual sync trigger must return HTTP 202 Accepted");
    assert.ok(latencyMs < 1000, `Async enqueue response must be fast (<1000ms over cloud TLS, actual: ${latencyMs}ms)`);

    const manualSyncBody = await manualSyncRes.json();
    assert.strictEqual(manualSyncBody.success, true);
    assert.strictEqual(manualSyncBody.data.status, "ENQUEUED");
    assert.strictEqual(manualSyncBody.data.accountId, accountAlice.id);
    assert.ok(manualSyncBody.data.jobId, "Response must include enqueued jobId");
    console.log(`  [4/7] REST API: POST /api/sync/manual returns HTTP 202 in ${latencyMs}ms: PASSED`);

    // =========================================================================
    // 5. ACCOUNT AUTHORIZATION & BOUNDARY ISOLATION
    // =========================================================================
    // Unauthenticated request -> 401
    const unauthRes = await fetch(`${baseUrl}/api/sync/manual`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accountId: accountAlice.id }),
    });
    assert.strictEqual(unauthRes.status, 401, "Unauthenticated request must return 401");

    // Cross-account isolation -> 404
    const crossAccountRes = await fetch(`${baseUrl}/api/sync/${accountBob.id}/status`, {
      method: "GET",
      headers: { Cookie: aliceCookie },
    });
    assert.strictEqual(crossAccountRes.status, 404, "Cross-account access must return 404");

    // Disconnected account -> 403
    const disconnectedRes = await fetch(`${baseUrl}/api/sync/manual`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: bobCookie,
      },
      body: JSON.stringify({ accountId: accountBob.id }),
    });
    assert.strictEqual(disconnectedRes.status, 403, "Disconnected account sync must return 403");
    console.log("  [5/7] Authorization guards: 401 unauth, 404 cross-account, 403 disconnected: PASSED");

    // =========================================================================
    // 6. BACKGROUND WORKER EXECUTION & MUTEX LOCK LIFECYCLE
    // =========================================================================
    // Verify processSyncJob handles simulated job and safely cleans up its lock
    const mockJob = {
      id: `test-job-${Date.now()}`,
      data: {
        accountId: accountAlice.id,
        userId: userAlice.id,
        syncType: "MANUAL",
      },
      updateProgress: async (p) => {},
    };

    // We stub syncMailbox behavior for this mock job by ensuring SyncState is ready
    await prisma.syncState.upsert({
      where: { accountId: accountAlice.id },
      create: { accountId: accountAlice.id, lastStatus: "IDLE" },
      update: { lastStatus: "IDLE" },
    });

    // syncMailbox will fail on mock credentials, but the worker must safely release the distributed lock in finally!
    try {
      await processSyncJob(mockJob, redisClient);
    } catch (err) {
      assert.ok(err.message, "Expected mock credential/Gmail error in test environment");
    }

    // Lock must be released immediately after processing
    const lockAfterRun = await redisClient.get(`lock:sync:account:${accountAlice.id}`);
    assert.strictEqual(lockAfterRun, null, "Mutex lock must be cleanly released after job finishes (or fails)");
    console.log("  [6/7] Background sync worker execution & mutex lock release: PASSED");

    // =========================================================================
    // 7. CONCURRENT JOB COALESCING (ACTIVE LOCK SKIPS OVERLAPPING RUN)
    // =========================================================================
    // Acquire the lock externally to simulate another active worker
    const foreignToken = await acquireSyncLock(redisClient, accountAlice.id, 60);
    assert.ok(foreignToken, "External active lock established");

    // Process job while lock is held -> must coalesce and skip
    const coalescedResult = await processSyncJob(mockJob, redisClient);
    assert.strictEqual(coalescedResult.skipped, true, "Job must skip execution when account is locked");
    assert.match(coalescedResult.reason, /already in progress/i, "Reason must indicate lock is active");

    // Clean up foreign lock
    await releaseSyncLock(redisClient, accountAlice.id, foreignToken);
    console.log("  [7/7] Concurrent job coalescing under active lock (skipped: true): PASSED");

    console.log("--- Test 3.3 Completed: 7/7 Assertions Passed ---");
  } catch (err) {
    console.error("❌ Test 3.3 Execution Error:", err);
    throw err;
  } finally {
    if (activeWorker) {
      await activeWorker.close().catch(() => {});
    }
    await shutdownWorkers("TEST", 3000).catch(() => {});
    if (testServer?.close) {
      await testServer.close().catch(() => {});
    }
    await cleanupTestEntities({
      userIds: [userAlice?.id, userBob?.id].filter(Boolean),
      accountIds: [accountAlice?.id, accountBob?.id].filter(Boolean),
    });
  }
}

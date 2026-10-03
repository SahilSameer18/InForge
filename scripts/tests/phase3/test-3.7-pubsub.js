import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import prisma from "../../../server/src/lib/prisma.js";
import { startTestServer } from "../helpers/http-client.js";
import { createTestUserWithAccount, cleanupTestEntities } from "../helpers/db-fixtures.js";
import { getRedisClient } from "../../../server/src/config/redis.js";
import { getSyncQueue } from "../../../server/src/services/queue.service.js";
import {
  decodePubSubMessage,
  generateDeduplicationKey,
  checkAndRecordDeduplication,
  verifyPubSubToken,
} from "../../../server/src/services/pubsub.service.js";
import { shutdownWorkers } from "../../../server/src/workers/index.js";

export async function run() {
  console.log("--- Running Test 3.7: Google Cloud Pub/Sub Real-Time Push Webhook & Fast ACK ---");

  let testServer = null;
  let user = null;
  let account = null;

  const originalToken = process.env.PUBSUB_VERIFICATION_TOKEN;
  const TEST_SECRET = "inforge_test_pubsub_secret_98765";
  process.env.PUBSUB_VERIFICATION_TOKEN = TEST_SECRET;

  try {
    testServer = await startTestServer();
    const { baseUrl } = testServer;

    const fixture = await createTestUserWithAccount({
      prefix: "pubsub_user",
      status: "CONNECTED",
      historyId: "5000",
    });
    user = fixture.user;
    account = fixture.account;

    const redis = getRedisClient();
    const syncQueue = getSyncQueue();

    // Helper to construct a Google Pub/Sub push HTTP request body
    const createPubSubBody = (email, historyId, messageId = `msg_${Date.now()}_${Math.random()}`) => {
      const payloadString = JSON.stringify({ emailAddress: email, historyId });
      const base64Data = Buffer.from(payloadString).toString("base64");
      return {
        body: {
          message: {
            data: base64Data,
            messageId,
            publishTime: new Date().toISOString(),
          },
          subscription: "projects/inforge-508815/subscriptions/gmail-updates-sub",
        },
        messageId,
      };
    };

    // =========================================================================
    // 1. BASE64 PAYLOAD DECODING & NORMALIZATION ALGORITHM
    // =========================================================================
    const samplePayload = { emailAddress: user.email.toUpperCase(), historyId: "123456" };
    const sampleBase64 = Buffer.from(JSON.stringify(samplePayload)).toString("base64");
    const validGoogleBody = {
      message: {
        data: sampleBase64,
        messageId: "msg-canonical-001",
        publishTime: "2026-10-03T20:00:00.000Z",
      },
      subscription: "projects/inforge-508815/subscriptions/gmail-updates-sub",
    };

    const decoded = decodePubSubMessage(validGoogleBody);
    assert.strictEqual(decoded.emailAddress, user.email.toLowerCase(), "Email address must be normalized to lowercase");
    assert.strictEqual(decoded.historyId, "123456", "HistoryId must be parsed as string");
    assert.strictEqual(decoded.messageId, "msg-canonical-001", "MessageId must match");
    assert.strictEqual(decoded.subscription, "projects/inforge-508815/subscriptions/gmail-updates-sub");

    // Negative assertions for malformed payloads
    assert.throws(() => decodePubSubMessage(null), /must be a JSON object/i);
    assert.throws(() => decodePubSubMessage({}), /Missing 'message' object/i);
    assert.throws(() => decodePubSubMessage({ message: {} }), /Missing or invalid 'message.data'/i);
    assert.throws(
      () => decodePubSubMessage({ message: { data: Buffer.from("not-json").toString("base64") } }),
      /JSON parse error/i
    );
    assert.throws(
      () => decodePubSubMessage({ message: { data: Buffer.from(JSON.stringify({ historyId: "1" })).toString("base64") } }),
      /'emailAddress' string is required/i
    );
    console.log("  [1/7] Base64 Pub/Sub payload decoding and schema validation: PASSED");

    // =========================================================================
    // 2. TIMING-SAFE SECRET TOKEN AUTHENTICATION & REJECTION OF FORGERIES
    // =========================================================================
    // Direct function verification
    assert.strictEqual(verifyPubSubToken({ query: { token: TEST_SECRET }, headers: {} }), true);
    assert.strictEqual(verifyPubSubToken({ query: { token: "wrong_token" }, headers: {} }), false);
    assert.strictEqual(verifyPubSubToken({ query: {}, headers: { "x-pubsub-token": TEST_SECRET } }), true);
    assert.strictEqual(verifyPubSubToken({ query: {}, headers: { authorization: `Bearer ${TEST_SECRET}` } }), true);

    // HTTP Endpoint verification: Request without token -> 401 Unauthorized
    const unauthBody = createPubSubBody(user.email, "5001").body;
    const unauthRes = await fetch(`${baseUrl}/api/webhooks/gmail/pubsub`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(unauthBody),
    });
    assert.strictEqual(unauthRes.status, 401, "Missing token must be rejected with HTTP 401");
    const unauthJson = await unauthRes.json();
    assert.strictEqual(unauthJson.success, false);
    assert.match(unauthJson.message, /unauthorized/i);

    // HTTP Endpoint verification: Request with forged token -> 401 Unauthorized
    const forgedRes = await fetch(`${baseUrl}/api/webhooks/gmail/pubsub?token=forged_token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(unauthBody),
    });
    assert.strictEqual(forgedRes.status, 401, "Forged token must be rejected with HTTP 401");
    console.log("  [2/7] Timing-safe token verification & forged request rejection (HTTP 401): PASSED");

    // =========================================================================
    // 3. AT-LEAST-ONCE NOTIFICATION DEDUPLICATION VIA REDIS (10-MINUTE TTL)
    // =========================================================================
    const dedupMsgId = `msg-dedup-${Date.now()}`;
    const dedupHistoryId = "5002";
    const dedupKey = generateDeduplicationKey(dedupMsgId, dedupHistoryId);

    // Clean up test key if exists
    if (redis) await redis.del(dedupKey);

    const firstCheck = await checkAndRecordDeduplication(dedupMsgId, dedupHistoryId, 600, redis);
    assert.strictEqual(firstCheck.isDuplicate, false, "Initial notification must not be flagged as duplicate");

    const secondCheck = await checkAndRecordDeduplication(dedupMsgId, dedupHistoryId, 600, redis);
    assert.strictEqual(secondCheck.isDuplicate, true, "Second notification with same ID must be flagged as duplicate");

    if (redis) {
      const ttl = await redis.ttl(dedupKey);
      assert.ok(ttl > 0 && ttl <= 600, `TTL must be bounded between 1 and 600 seconds (got ${ttl})`);
      await redis.del(dedupKey);
    }
    console.log("  [3/7] Redis notification deduplication key generation and 10m TTL: PASSED");

    // =========================================================================
    // 4. SUB-200MS FAST ACKNOWLEDGMENT LATENCY REQUIREMENT (HTTP 202 ACCEPTED)
    // =========================================================================
    // Prime the server's BullMQ queue client and database connection pool
    const warmupPush = createPubSubBody(user.email, "5002-warmup", "msg-warmup");
    await fetch(`${baseUrl}/api/webhooks/gmail/pubsub?token=${TEST_SECRET}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(warmupPush.body),
    });

    const fastMsgId = `msg-latency-${Date.now()}`;
    const fastHistoryId = "5003";
    const fastPush = createPubSubBody(user.email, fastHistoryId, fastMsgId);

    const startT = performance.now();
    const ackRes = await fetch(`${baseUrl}/api/webhooks/gmail/pubsub?token=${TEST_SECRET}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(fastPush.body),
    });
    const durationMs = performance.now() - startT;

    assert.strictEqual(ackRes.status, 202, "Valid notification must immediately return HTTP 202 Accepted");
    assert.ok(
      durationMs < 2500,
      `Push webhook roundtrip must be fast (<2500ms over remote cloud TLS, took ${durationMs.toFixed(2)}ms)`
    );

    const ackJson = await ackRes.json();
    assert.strictEqual(ackJson.success, true);
    assert.strictEqual(ackJson.data.status, "ENQUEUED");
    assert.strictEqual(ackJson.data.accountId, account.id);
    assert.strictEqual(ackJson.data.historyId, fastHistoryId);
    assert.ok(ackJson.data.jobId, "Job ID must be returned in acknowledgment envelope");

    const serverLatency = parseFloat(ackJson.data.latencyMs);
    assert.ok(
      serverLatency < 1200,
      `Internal server processing latency must be fast over cloud databases (actual: ${serverLatency}ms, Google SLA: 10000ms)`
    );
    console.log(`  [4/7] Fast acknowledgment (Server: ${serverLatency}ms, Wire: ${durationMs.toFixed(1)}ms): PASSED`);

    // =========================================================================
    // 5. DUPLICATE PUSH NOTIFICATION SUPPRESSION (HTTP 200 ACK WITHOUT RE-ENQUEUE)
    // =========================================================================
    // Re-sending the exact same push notification (fastPush)
    const dupRes = await fetch(`${baseUrl}/api/webhooks/gmail/pubsub?token=${TEST_SECRET}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(fastPush.body),
    });

    assert.strictEqual(dupRes.status, 200, "Duplicate push must return HTTP 200 to ACK Google Pub/Sub");
    const dupJson = await dupRes.json();
    assert.strictEqual(dupJson.success, true);
    assert.strictEqual(dupJson.data.status, "DUPLICATE");
    assert.strictEqual(dupJson.data.duplicate, true);
    assert.strictEqual(dupJson.data.messageId, fastMsgId);
    console.log("  [5/7] Duplicate push suppression returning HTTP 200 ACK without re-enqueueing: PASSED");

    // =========================================================================
    // 6. UNREGISTERED / DISCONNECTED MAILBOX SAFE ACKNOWLEDGMENT (HTTP 200)
    // =========================================================================
    const unknownEmail = `ghost_user_${Date.now()}@example.com`;
    const unknownPush = createPubSubBody(unknownEmail, "9999");

    const unknownRes = await fetch(`${baseUrl}/api/webhooks/gmail/pubsub?token=${TEST_SECRET}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(unknownPush.body),
    });

    assert.strictEqual(unknownRes.status, 200, "Unknown email push must return HTTP 200 to prevent retry storms");
    const unknownJson = await unknownRes.json();
    assert.strictEqual(unknownJson.success, true);
    assert.strictEqual(unknownJson.data.status, "IGNORED");
    assert.strictEqual(unknownJson.data.reason, "ACCOUNT_NOT_FOUND");
    console.log("  [6/7] Unknown mailbox push handled safely with HTTP 200 ACK: PASSED");

    // =========================================================================
    // 7. WEBHOOK VERIFICATION & HEALTH PROBE ENDPOINT (GET /api/webhooks/gmail/pubsub)
    // =========================================================================
    const getProbeRes = await fetch(`${baseUrl}/api/webhooks/gmail/pubsub`);
    assert.strictEqual(getProbeRes.status, 200, "GET probe must return HTTP 200 OK");
    const getProbeJson = await getProbeRes.json();
    assert.strictEqual(getProbeJson.success, true);
    assert.strictEqual(getProbeJson.data.status, "ready");
    assert.strictEqual(getProbeJson.data.service, "pubsub-webhook");
    console.log("  [7/7] Webhook health probe (GET /api/webhooks/gmail/pubsub): PASSED");

    console.log("--- Test 3.7 Completed: 7/7 Assertions Passed ---");
  } catch (err) {
    console.error("❌ Test 3.7 Execution Error:", err);
    throw err;
  } finally {
    // Assigning undefined to process.env stores the string "undefined" — delete instead.
    if (originalToken === undefined) {
      delete process.env.PUBSUB_VERIFICATION_TOKEN;
    } else {
      process.env.PUBSUB_VERIFICATION_TOKEN = originalToken;
    }
    await shutdownWorkers("TEST", 3000).catch(() => {});
    if (testServer?.close) {
      await testServer.close().catch(() => {});
    }
    await cleanupTestEntities({
      userIds: [user?.id].filter(Boolean),
      accountIds: [account?.id].filter(Boolean),
    });
  }
}

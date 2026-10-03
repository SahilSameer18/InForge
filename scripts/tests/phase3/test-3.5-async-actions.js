import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import prisma from "../../../server/src/lib/prisma.js";
import { startTestServer, createSessionCookie } from "../helpers/http-client.js";
import { createTestUserWithAccount, cleanupTestEntities } from "../helpers/db-fixtures.js";
import { setClientOverride } from "../../../server/src/services/gmail.service.js";
import { getRedisClient } from "../../../server/src/config/redis.js";
import { getActionsQueue, closeAllQueues } from "../../../server/src/services/queue.service.js";
import {
  enqueueActionJob,
  generateIdempotencyKey,
  rollbackAction,
} from "../../../server/src/services/actions.service.js";
import {
  processActionJob,
  startActionsWorker,
} from "../../../server/src/workers/actions.worker.js";
import { shutdownWorkers } from "../../../server/src/workers/index.js";

/**
 * Creates a stateful mock Gmail client that tracks message labels for verification.
 */
function createMockGmailClient(initialLabelsByMessageId = {}) {
  const messageLabels = { ...initialLabelsByMessageId };
  const labelRegistry = [];
  let labelCounter = 0;

  const client = {
    request: async ({ url, method = "GET", data }) => {
      if (url.endsWith("/labels") && method === "GET") {
        return { data: { labels: labelRegistry } };
      }
      if (url.endsWith("/labels") && method === "POST") {
        labelCounter += 1;
        const newLabel = { id: `Label_${labelCounter}`, name: data?.name || "TestLabel" };
        labelRegistry.push(newLabel);
        return { data: newLabel };
      }
      const modifyMatch = url.match(/\/messages\/([^/]+)\/modify$/);
      if (modifyMatch) {
        const messageId = modifyMatch[1];
        const current = new Set(messageLabels[messageId] || []);
        for (const id of data?.addLabelIds || []) current.add(id);
        for (const id of data?.removeLabelIds || []) current.delete(id);
        const updated = [...current];
        messageLabels[messageId] = updated;
        return { data: { id: messageId, labelIds: updated } };
      }
      return { data: {} };
    },
  };

  return { client, messageLabels, labelRegistry };
}

export async function run() {
  console.log("--- Running Test 3.5: Actions Queue, Cryptographic Idempotency & Reversible Execution ---");

  let testServer = null;
  let user = null;
  let account = null;
  let activeWorker = null;

  try {
    testServer = await startTestServer();
    const { baseUrl } = testServer;

    const fixture = await createTestUserWithAccount({
      prefix: "async_actions",
      status: "CONNECTED",
    });
    user = fixture.user;
    account = fixture.account;

    const userCookie = createSessionCookie({
      userId: user.id,
      email: user.email,
      activeAccountId: account.id,
    });

    const redisClient = getRedisClient();

    // =========================================================================
    // 1. CRYPTOGRAPHIC IDEMPOTENCY KEY DERIVATION
    // =========================================================================
    const testPropId = "prop-uuid-test-1234";
    const testAction = "ARCHIVE";
    const expectedKey = createHash("sha256")
      .update(`${testPropId}:${testAction}:${user.id}`)
      .digest("hex");

    const derivedKey = generateIdempotencyKey(testPropId, testAction, user.id);
    assert.strictEqual(
      derivedKey,
      expectedKey,
      "generateIdempotencyKey must produce an exact SHA-256 digest of proposalId:actionType:userId"
    );
    assert.strictEqual(derivedKey.length, 64, "SHA-256 hex digest must be strictly 64 characters");
    console.log("  [1/7] Cryptographic SHA-256 idempotency key generation: PASSED");

    // =========================================================================
    // 2. ENQUEUE ACTION JOB CONTRACT & METADATA PERSISTENCE
    // =========================================================================
    const enqueueRes = await enqueueActionJob({
      proposalId: testPropId,
      actionType: "ARCHIVE",
      userId: user.id,
      accountId: account.id,
      emailId: "email-dummy",
    });

    assert.strictEqual(enqueueRes.status, "ENQUEUED", "enqueueActionJob must return status ENQUEUED");
    assert.ok(enqueueRes.jobId, "enqueueActionJob must return a valid BullMQ jobId");
    assert.strictEqual(enqueueRes.idempotencyKey, expectedKey);
    console.log("  [2/7] enqueueActionJob BullMQ contract & idempotency metadata: PASSED");

    // =========================================================================
    // 3. REST API: POST /api/recommendations/:id/approve?async=true RETURNS HTTP 202
    // =========================================================================
    const emailNewsletter = await prisma.emailRecord.create({
      data: {
        id: `msg_async_nl_${Date.now()}`,
        accountId: account.id,
        threadId: "thread_async_nl_001",
        sender: "newsletter@substack.com",
        senderDomain: "substack.com",
        subject: "Weekly AI Digest #42",
        snippet: "Here is your weekly summary of tech news...",
        receivedAt: new Date(),
        category: "NEWSLETTER",
        labels: ["INBOX", "UNREAD"],
      },
    });

    const proposalNewsletter = await prisma.actionProposal.create({
      data: {
        emailId: emailNewsletter.id,
        proposedAction: "ARCHIVE",
        confidence: 0.95,
        riskLevel: "SAFE",
        decision: "REQUIRE_APPROVAL",
        status: "PROPOSED",
        reason: "Newsletter detected; proposal pending user confirmation.",
      },
    });

    const startApiTime = Date.now();
    const asyncApproveRes = await fetch(
      `${baseUrl}/api/recommendations/${proposalNewsletter.id}/approve?async=true`,
      {
        method: "POST",
        headers: { Cookie: userCookie },
      }
    );
    const apiLatencyMs = Date.now() - startApiTime;

    assert.strictEqual(
      asyncApproveRes.status,
      202,
      `POST /api/recommendations/:id/approve?async=true must return 202 Accepted. Got: ${asyncApproveRes.status}`
    );

    const approveBody = await asyncApproveRes.json();
    assert.strictEqual(approveBody.success, true);
    assert.strictEqual(approveBody.data.status, "ENQUEUED");
    assert.ok(approveBody.data.jobId, "Response must include BullMQ jobId");
    assert.ok(approveBody.data.idempotencyKey, "Response must include idempotencyKey");

    // Verify DB status transitioned atomically to APPROVED
    const dbProposalPostApprove = await prisma.actionProposal.findUnique({
      where: { id: proposalNewsletter.id },
    });
    assert.strictEqual(dbProposalPostApprove.status, "APPROVED");
    console.log(`  [3/7] REST API: POST /api/recommendations/:id/approve?async=true returns HTTP 202 in ${apiLatencyMs}ms: PASSED`);

    // =========================================================================
    // 4. WORKER EXECUTION & ATOMIC AUDIT LOG CREATION
    // =========================================================================
    const { client: mockGmail, messageLabels } = createMockGmailClient({
      [emailNewsletter.id]: ["INBOX", "UNREAD"],
    });
    setClientOverride(mockGmail);

    // Process the enqueued job via processActionJob
    const jobResult = await processActionJob({
      data: {
        proposalId: proposalNewsletter.id,
        actionType: "ARCHIVE",
        userId: user.id,
        accountId: account.id,
        emailId: emailNewsletter.id,
        idempotencyKey: approveBody.data.idempotencyKey,
      },
      updateProgress: async () => {},
    });

    assert.strictEqual(jobResult.success, true, "Worker job execution must succeed");
    assert.ok(jobResult.auditLog, "Worker must return created AuditLog record");

    // Verify proposal transitioned to EXECUTED
    const finalProposal = await prisma.actionProposal.findUnique({
      where: { id: proposalNewsletter.id },
    });
    assert.strictEqual(finalProposal.status, "EXECUTED");

    // Verify email labels modified in DB
    const finalEmail = await prisma.emailRecord.findUnique({
      where: { id: emailNewsletter.id },
    });
    assert.ok(!finalEmail.labels.includes("INBOX"), "INBOX label must have been removed");

    // Verify AuditLog snapshot contains pre-mutation labels
    assert.deepEqual(jobResult.auditLog.previousState.labels, ["INBOX", "UNREAD"]);
    console.log("  [4/7] Background worker execution, Gmail mutation & AuditLog snapshotting: PASSED");

    // =========================================================================
    // 5. CRYPTOGRAPHIC IDEMPOTENCY: DUPLICATE JOB SUPPRESSION
    // =========================================================================
    // Dispatch identical job with the exact same idempotency key
    const duplicateJobResult = await processActionJob({
      data: {
        proposalId: proposalNewsletter.id,
        actionType: "ARCHIVE",
        userId: user.id,
        accountId: account.id,
        emailId: emailNewsletter.id,
        idempotencyKey: approveBody.data.idempotencyKey,
      },
      updateProgress: async () => {},
    });

    assert.strictEqual(duplicateJobResult.success, true);
    assert.strictEqual(duplicateJobResult.skipped, true);
    assert.strictEqual(
      duplicateJobResult.reason,
      "DUPLICATE",
      "Duplicate execution with existing idempotency key must return DUPLICATE"
    );

    // Test DB-level fallback when proposal is already executed but key is not in Redis
    if (redisClient) {
      const dbSkippedResult = await processActionJob({
        data: {
          proposalId: proposalNewsletter.id,
          actionType: "ARCHIVE",
          userId: user.id,
          accountId: account.id,
          emailId: emailNewsletter.id,
          idempotencyKey: "fresh-key-for-db-check-" + Date.now(),
        },
        updateProgress: async () => {},
      });

      assert.strictEqual(dbSkippedResult.success, true);
      assert.strictEqual(dbSkippedResult.skipped, true);
      assert.strictEqual(
        dbSkippedResult.reason,
        "ALREADY_EXECUTED",
        "Duplicate execution on already-executed proposal must be safely skipped at database level"
      );
    }

    // Test raw Redis duplicate lock suppression
    if (redisClient) {
      const freshKey = "test-dup-key-" + Date.now();
      await redisClient.set(`idempotency:${freshKey}`, "PROCESSING", "EX", 60);

      const suppressedResult = await processActionJob({
        data: {
          proposalId: proposalNewsletter.id,
          actionType: "ARCHIVE",
          userId: user.id,
          idempotencyKey: freshKey,
        },
      });

      assert.strictEqual(suppressedResult.skipped, true);
      assert.strictEqual(suppressedResult.reason, "DUPLICATE");
      await redisClient.del(`idempotency:${freshKey}`);
    }
    console.log("  [5/7] Cryptographic idempotency key deduplication (duplicate suppression): PASSED");

    // =========================================================================
    // 6. HARD INVARIANT: SAFETY ENGINE DENY PROPOSAL NEVER EXECUTED
    // =========================================================================
    const emailBankAlert = await prisma.emailRecord.create({
      data: {
        id: `msg_async_bank_${Date.now()}`,
        accountId: account.id,
        threadId: "thread_async_bank_002",
        sender: "security@chase.com",
        senderDomain: "chase.com",
        subject: "Security Alert: Unusual login attempt detected",
        snippet: "We detected a login from a new device.",
        receivedAt: new Date(),
        category: "PROTECTED",
        isProtected: true,
        protectedCategory: "SECURITY_ALERT",
        labels: ["INBOX", "UNREAD", "IMPORTANT"],
      },
    });

    const proposalVetoed = await prisma.actionProposal.create({
      data: {
        emailId: emailBankAlert.id,
        proposedAction: "ARCHIVE",
        confidence: 0.99,
        riskLevel: "CRITICAL",
        decision: "DENY", // Rule 1 mechanical immunity veto
        status: "PROPOSED",
        reason: "Rule 1 Protection Invariant: Security alerts cannot be archived.",
      },
    });

    // Attempting to execute a DENY proposal in the worker must fail with Invariant Violation
    await assert.rejects(
      async () => {
        await processActionJob({
          data: {
            proposalId: proposalVetoed.id,
            actionType: "ARCHIVE",
            userId: user.id,
            accountId: account.id,
            emailId: emailBankAlert.id,
          },
          updateProgress: async () => {},
        });
      },
      /Invariant Violation.*decision DENY/,
      "Worker must throw an unrecoverable error when attempting to execute a DENY proposal"
    );

    // Verify email was not touched
    const untouchedBankEmail = await prisma.emailRecord.findUnique({
      where: { id: emailBankAlert.id },
    });
    assert.ok(untouchedBankEmail.labels.includes("INBOX"));
    console.log("  [6/7] Rule 1/Rule 2 Safety Engine DENY mechanical immunity invariant: PASSED");

    // =========================================================================
    // 7. REVERSIBLE EXECUTION: 1-CLICK ROLLBACK OF ASYNC MUTATION
    // =========================================================================
    const rollbackResult = await rollbackAction({
      auditLogId: jobResult.auditLog.id,
      userId: user.id,
    });

    assert.strictEqual(rollbackResult.auditLog.reverted, true, "AuditLog must be marked reverted");

    // Verify email labels restored to original pre-mutation state
    const revertedEmail = await prisma.emailRecord.findUnique({
      where: { id: emailNewsletter.id },
    });
    assert.deepEqual(
      revertedEmail.labels,
      ["INBOX", "UNREAD"],
      "EmailRecord labels must be restored to original ['INBOX', 'UNREAD'] state"
    );
    console.log("  [7/7] Reversible execution & 1-Click Rollback integrity on async mutation: PASSED");

    console.log("--- Test 3.5 Completed: 7/7 Assertions Passed ---");
  } finally {
    setClientOverride(null);
    if (activeWorker) {
      await activeWorker.close().catch(() => {});
    }
    await shutdownWorkers("TEST", 3000).catch(() => {});
    if (user) {
      // cleanupTestEntities takes ID arrays; passing a bare id silently deleted nothing and
      // leaked every fixture row into the shared database.
      await cleanupTestEntities({
        userIds: [user.id],
        accountIds: account ? [account.id] : [],
      });
    }
    if (testServer) {
      await testServer.close().catch(() => {});
    }
  }
}

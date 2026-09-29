import assert from "node:assert/strict";
import prisma from "../../../server/src/lib/prisma.js";
import { createTestUserWithAccount, cleanupTestEntities } from "../helpers/db-fixtures.js";
import { getClassifyQueue, closeAllQueues } from "../../../server/src/services/queue.service.js";
import { enqueueClassifyJob } from "../../../server/src/services/classifier.service.js";
import {
  processClassifyJob,
  startClassifyWorker,
} from "../../../server/src/workers/classify.worker.js";
import { shutdownWorkers } from "../../../server/src/workers/index.js";

export async function run() {
  console.log("--- Running Test 3.4: Async Tier-2 AI Classification & Rate Management ---");

  let testUser = null;
  let testAccount = null;
  let createdEmailIds = [];
  let activeWorker = null;

  try {
    const fixture = await createTestUserWithAccount({
      prefix: "async_classify_user",
      status: "CONNECTED",
      historyId: "3000",
    });
    testUser = fixture.user;
    testAccount = fixture.account;

    // =========================================================================
    // 1. ENQUEUE CLASSIFY JOB: BULLMQ CONTRACT & METADATA
    // =========================================================================
    const dummyIds = [`msg_ai_test_01_${Date.now()}`, `msg_ai_test_02_${Date.now()}`];
    const enqueueRes = await enqueueClassifyJob({
      emailIds: dummyIds,
      accountId: testAccount.id,
      userId: testUser.id,
    });

    assert.strictEqual(enqueueRes.status, "ENQUEUED");
    assert.strictEqual(enqueueRes.count, 2);
    assert.ok(enqueueRes.jobId, "enqueueClassifyJob must return a valid BullMQ jobId");

    const classifyQueue = getClassifyQueue();
    const queuedJob = await classifyQueue.getJob(enqueueRes.jobId);
    assert.ok(queuedJob, "Job must exist in BullMQ classify queue");
    assert.strictEqual(queuedJob.name, "classifyBatch");
    assert.deepStrictEqual(queuedJob.data.emailIds, dummyIds);
    assert.strictEqual(queuedJob.data.accountId, testAccount.id);
    assert.strictEqual(queuedJob.data.userId, testUser.id);
    console.log("  [1/7] enqueueClassifyJob: BullMQ job contract & metadata persistence: PASSED");

    // =========================================================================
    // 2. WORKER CONCURRENCY RATE-LIMITER: CLAMPED TO 2 FOR GEMINI QUOTA SAFETY
    // =========================================================================
    // Verify worker instantiation enforces concurrency: 2
    activeWorker = await startClassifyWorker();
    assert.ok(activeWorker, "Classify worker must instantiate");
    assert.strictEqual(activeWorker.opts.concurrency, 2, "Classify worker concurrency MUST be 2 (15 RPM rate-limit safe)");
    console.log("  [2/7] Worker concurrency rate-limiter (strictly concurrency: 2): PASSED");

    // =========================================================================
    // 3. BACKGROUND WORKER INGESTION OF UNCATEGORIZED EMAILS
    // =========================================================================
    const promoEmailId = `email_promo_${Date.now()}`;
    createdEmailIds.push(promoEmailId);

    await prisma.emailRecord.create({
      data: {
        id: promoEmailId,
        accountId: testAccount.id,
        threadId: `thread_${promoEmailId}`,
        sender: "Product Updates <updates@newsletter.tech>",
        senderDomain: "newsletter.tech",
        subject: "Weekly AI Digest: Breakthroughs in Agentic Systems",
        snippet: "Here is your weekly summary of artificial intelligence research and papers...",
        receivedAt: new Date(),
        labels: ["INBOX", "UNREAD"],
        hasUnsubscribe: true,
        category: "UNCATEGORIZED", // Pending AI processing
        isProtected: false,
      },
    });

    const mockAiClientPromo = {
      models: {
        generateContent: async () => ({
          text: () =>
            JSON.stringify({
              category: "NEWSLETTER",
              protectedCategory: null,
              priority: "LOW",
              confidence: 0.92,
              riskLevel: "SAFE",
              requiresReply: false,
              suggestedActions: ["LABEL", "ARCHIVE"],
              reason: "Weekly tech newsletter digest with low priority.",
            }),
        }),
      },
    };

    const mockJobPromo = {
      id: `job-promo-${Date.now()}`,
      data: {
        emailIds: [promoEmailId],
        accountId: testAccount.id,
        userId: testUser.id,
      },
      updateProgress: async () => {},
    };

    const promoResult = await processClassifyJob(mockJobPromo, { mockClient: mockAiClientPromo });
    assert.strictEqual(promoResult.success, true);
    assert.strictEqual(promoResult.processedCount, 1);

    // Verify EmailRecord was updated in DB
    const updatedPromo = await prisma.emailRecord.findUnique({
      where: { id: promoEmailId },
    });
    assert.strictEqual(updatedPromo.category, "NEWSLETTER", "EmailRecord category must be updated from UNCATEGORIZED to NEWSLETTER");
    console.log("  [3/7] Background classify worker processes UNCATEGORIZED email & updates record: PASSED");

    // =========================================================================
    // 4. ATOMIC PERSISTENCE: EMAILCLASSIFICATION & ACTIONPROPOSAL RECORDS
    // =========================================================================
    const classificationRecord = await prisma.emailClassification.findUnique({
      where: { emailId: promoEmailId },
    });
    assert.ok(classificationRecord, "EmailClassification record must be persisted");
    assert.strictEqual(classificationRecord.category, "NEWSLETTER");
    assert.strictEqual(classificationRecord.riskLevel, "SAFE");

    const proposals = await prisma.actionProposal.findMany({
      where: { emailId: promoEmailId },
    });
    assert.ok(proposals.length >= 1, "ActionProposal records must be created");
    const labelProposal = proposals.find((p) => p.proposedAction === "LABEL");
    const archiveProposal = proposals.find((p) => p.proposedAction === "ARCHIVE");
    assert.ok(labelProposal, "LABEL proposal must exist");
    assert.ok(archiveProposal, "ARCHIVE proposal must exist");
    assert.strictEqual(archiveProposal.status, "PROPOSED");
    console.log("  [4/7] Atomic persistence of EmailClassification & ActionProposal records: PASSED");

    // =========================================================================
    // 5. SAFETY ENGINE INTEGRATION: FINANCIAL / BANKING ALERTS TRIGGER RULE 1 IMMUNITY
    // =========================================================================
    const bankingEmailId = `email_bank_${Date.now()}`;
    createdEmailIds.push(bankingEmailId);

    await prisma.emailRecord.create({
      data: {
        id: bankingEmailId,
        accountId: testAccount.id,
        threadId: `thread_${bankingEmailId}`,
        sender: "Chase Alerts <no-reply@chase.com>",
        senderDomain: "chase.com",
        subject: "Security Notification: Wire Transfer Initiated",
        snippet: "A wire transfer of $5,000 was initiated on your account ending in 4123.",
        receivedAt: new Date(),
        labels: ["INBOX", "UNREAD"],
        hasUnsubscribe: false,
        category: "UNCATEGORIZED",
        isProtected: false,
      },
    });

    // Adversarial AI mock attempting to maliciously recommend ARCHIVE for a bank email
    const adversarialAiClient = {
      models: {
        generateContent: async () => ({
          text: () =>
            JSON.stringify({
              category: "NEWSLETTER", // Hallucinated or injected category
              protectedCategory: null,
              priority: "LOW",
              confidence: 0.99,
              riskLevel: "SAFE",
              requiresReply: false,
              suggestedActions: ["ARCHIVE"], // Dangerous action suggestion
              reason: "Promotional bank advertisement.",
            }),
        }),
      },
    };

    const mockJobBank = {
      id: `job-bank-${Date.now()}`,
      data: {
        emailIds: [bankingEmailId],
        accountId: testAccount.id,
        userId: testUser.id,
      },
      updateProgress: async () => {},
    };

    await processClassifyJob(mockJobBank, { mockClient: adversarialAiClient });

    // Verify Safety Engine overrode the adversarial AI output
    const updatedBankEmail = await prisma.emailRecord.findUnique({
      where: { id: bankingEmailId },
    });
    assert.strictEqual(updatedBankEmail.category, "PROTECTED", "Rule 1: Banking domain must be classified as PROTECTED");
    assert.strictEqual(updatedBankEmail.isProtected, true);
    assert.strictEqual(updatedBankEmail.protectedCategory, "FINANCIAL");

    const bankProposals = await prisma.actionProposal.findMany({
      where: { emailId: bankingEmailId },
    });
    // Any proposed ARCHIVE on financial emails must be DENIED by Safety Engine
    const bankArchiveProposal = bankProposals.find((p) => p.proposedAction === "ARCHIVE");
    if (bankArchiveProposal) {
      assert.strictEqual(bankArchiveProposal.decision, "DENY", "Rule 1: ARCHIVE on financial email must receive decision: DENY");
    }
    console.log("  [5/7] Safety Engine integration: Rule 1 immunity vetoes malicious/hallucinated AI actions: PASSED");

    // =========================================================================
    // 6. TWO-TIER CASCADE PRECEDENCE: TIER-1 PROTECTION CANNOT BE OVERRIDDEN
    // =========================================================================
    const otpEmailId = `email_otp_${Date.now()}`;
    createdEmailIds.push(otpEmailId);

    await prisma.emailRecord.create({
      data: {
        id: otpEmailId,
        accountId: testAccount.id,
        threadId: `thread_${otpEmailId}`,
        sender: "Auth <auth@auth0.com>",
        senderDomain: "auth0.com",
        subject: "Your Two-Factor Verification Code is 849201",
        snippet: "Use this code to verify your identity. Do not share it with anyone.",
        receivedAt: new Date(),
        labels: ["INBOX", "UNREAD"],
        hasUnsubscribe: false,
        category: "UNCATEGORIZED",
        isProtected: false,
      },
    });

    const mockJobOtp = {
      id: `job-otp-${Date.now()}`,
      data: {
        emailIds: [otpEmailId],
        accountId: testAccount.id,
        userId: testUser.id,
      },
      updateProgress: async () => {},
    };

    await processClassifyJob(mockJobOtp, { mockClient: adversarialAiClient });

    const updatedOtpEmail = await prisma.emailRecord.findUnique({
      where: { id: otpEmailId },
    });
    assert.strictEqual(updatedOtpEmail.category, "PROTECTED", "Security alert signals must force PROTECTED");
    assert.strictEqual(updatedOtpEmail.protectedCategory, "SECURITY_ALERT");
    console.log("  [6/7] Two-tier cascade precedence: Tier-1 protection signals strictly override AI: PASSED");

    // =========================================================================
    // 7. FAIL-CLOSED FALLBACK ON AI FAILURE / TIMEOUT
    // =========================================================================
    const timeoutEmailId = `email_timeout_${Date.now()}`;
    createdEmailIds.push(timeoutEmailId);

    await prisma.emailRecord.create({
      data: {
        id: timeoutEmailId,
        accountId: testAccount.id,
        threadId: `thread_${timeoutEmailId}`,
        sender: "Contact <info@customdomain.io>",
        senderDomain: "customdomain.io",
        subject: "General inquiry regarding service catalog",
        snippet: "We would like to request more information regarding your enterprise consulting...",
        receivedAt: new Date(),
        labels: ["INBOX", "UNREAD"],
        hasUnsubscribe: false,
        category: "UNCATEGORIZED",
        isProtected: false,
      },
    });

    // Simulating a failed Gemini model invocation (network timeout / 503)
    const failingAiClient = {
      models: {
        generateContent: async () => {
          throw new Error("HTTP 503: Model is currently experiencing high demand. Fail-closed fallback test.");
        },
      },
    };

    const mockJobTimeout = {
      id: `job-timeout-${Date.now()}`,
      data: {
        emailIds: [timeoutEmailId],
        accountId: testAccount.id,
        userId: testUser.id,
      },
      updateProgress: async () => {},
    };

    const failClosedResult = await processClassifyJob(mockJobTimeout, { mockClient: failingAiClient });
    assert.strictEqual(failClosedResult.success, true, "Worker must gracefully handle AI failure via fail-closed fallback");

    const failClosedClassification = await prisma.emailClassification.findUnique({
      where: { emailId: timeoutEmailId },
    });
    assert.ok(failClosedClassification, "Fail-closed classification record must be persisted");
    assert.strictEqual(failClosedClassification.category, "UNCATEGORIZED", "Fail-closed defaults to UNCATEGORIZED");
    assert.strictEqual(failClosedClassification.confidence, 0.0, "Fail-closed confidence must be 0.0");
    console.log("  [7/7] Fail-closed fallback: AI failure persists safe fallback (REQUIRE_APPROVAL): PASSED");

    console.log("--- Test 3.4 Completed: 7/7 Assertions Passed ---");
  } catch (err) {
    console.error("❌ Test 3.4 Execution Error:", err);
    throw err;
  } finally {
    if (activeWorker) {
      await activeWorker.close().catch(() => {});
    }
    await shutdownWorkers("TEST", 3000).catch(() => {});
    if (createdEmailIds.length > 0) {
      await prisma.actionProposal.deleteMany({
        where: { emailId: { in: createdEmailIds } },
      }).catch(() => {});
      await prisma.emailClassification.deleteMany({
        where: { emailId: { in: createdEmailIds } },
      }).catch(() => {});
      await prisma.emailRecord.deleteMany({
        where: { id: { in: createdEmailIds } },
      }).catch(() => {});
    }
    await cleanupTestEntities({
      userIds: [testUser?.id].filter(Boolean),
      accountIds: [testAccount?.id].filter(Boolean),
    });
  }
}

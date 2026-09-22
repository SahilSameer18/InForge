import assert from "node:assert/strict";
import prisma from "../../../server/src/lib/prisma.js";
import { setClientOverride } from "../../../server/src/services/gmail.service.js";
import { executeAction, rollbackAction } from "../../../server/src/services/actions.service.js";
import { createTestUserWithAccount, cleanupTestEntities } from "../helpers/db-fixtures.js";

/**
 * Creates a stateful mock Gmail client that tracks per-message labels and
 * a label registry, so a round-trip execute -> rollback test reflects
 * realistic Gmail-side label mutation rather than a stubbed no-op.
 */
function createMockGmailClient(initialLabelsByMessageId = {}) {
  const messageLabels = { ...initialLabelsByMessageId };
  const labelRegistry = []; // { id, name }
  let labelCounter = 0;

  const client = {
    request: async ({ url, method = "GET", data }) => {
      if (url.endsWith("/labels") && method === "GET") {
        return { data: { labels: labelRegistry } };
      }
      if (url.endsWith("/labels") && method === "POST") {
        labelCounter += 1;
        const newLabel = { id: `Label_${labelCounter}`, name: data.name };
        labelRegistry.push(newLabel);
        return { data: newLabel };
      }
      const modifyMatch = url.match(/\/messages\/([^/]+)\/modify$/);
      if (modifyMatch) {
        const messageId = modifyMatch[1];
        const current = new Set(messageLabels[messageId] || []);
        for (const id of data.addLabelIds || []) current.add(id);
        for (const id of data.removeLabelIds || []) current.delete(id);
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
  console.log("--- Running Test 2.3: Action Execution Service & 1-Click Rollback ---");

  let testUser;
  let testAccount;

  try {
    const fixture = await createTestUserWithAccount({ prefix: "actions" });
    testUser = fixture.user;
    testAccount = fixture.account;

    // =========================================================================
    // 1. DEFENSE IN DEPTH: TRASH IS NEVER EXECUTED, EVEN IF FORCED
    // =========================================================================
    await assert.rejects(
      () => executeAction({ accountId: testAccount.id, emailId: "any", actionType: "TRASH", proposalId: "any" }),
      /not allowlisted/i,
      "executeAction must refuse TRASH regardless of caller input"
    );
    console.log("  [1/8] Defense in depth (TRASH always refused): PASSED");

    // =========================================================================
    // 2. ROUND-TRIP: ARCHIVE EXECUTION (ALLOW_AUTO PATH)
    // =========================================================================
    const archiveEmail = await prisma.emailRecord.create({
      data: {
        id: `msg-actions-archive-${Date.now()}`,
        accountId: testAccount.id,
        threadId: "thread-archive",
        sender: "newsletter@substack.com",
        senderDomain: "substack.com",
        subject: "Weekly Dispatch #12",
        snippet: "This week's top stories.",
        receivedAt: new Date(),
        category: "NEWSLETTER",
        isProtected: false,
        labels: ["INBOX", "UNREAD"],
      },
    });

    const archiveProposal = await prisma.actionProposal.create({
      data: {
        emailId: archiveEmail.id,
        proposedAction: "ARCHIVE",
        reason: "High-confidence newsletter",
        confidence: 0.97,
        riskLevel: "SAFE",
        decision: "ALLOW_AUTO",
        status: "PROPOSED",
      },
    });

    const { client: mockClient, messageLabels } = createMockGmailClient({
      [archiveEmail.id]: ["INBOX", "UNREAD"],
    });
    setClientOverride(mockClient);

    const archiveResult = await executeAction({
      accountId: testAccount.id,
      emailId: archiveEmail.id,
      actionType: "ARCHIVE",
      proposalId: archiveProposal.id,
    });

    assert.ok(!archiveResult.emailRecord.labels.includes("INBOX"), "INBOX label must be removed after archive");
    assert.equal(archiveResult.proposal.status, "EXECUTED");
    assert.deepEqual(archiveResult.auditLog.previousState, { labels: ["INBOX", "UNREAD"], isRead: false });
    assert.equal(archiveResult.auditLog.reverted, false);
    assert.deepEqual(archiveResult.auditLog.targetEmailIds, [archiveEmail.id]);
    console.log("  [2/8] Round-trip ARCHIVE execution (labels updated, proposal EXECUTED, AuditLog snapshot correct): PASSED");

    // =========================================================================
    // 3. 1-CLICK ROLLBACK: RESTORES PRIOR LABEL STATE
    // =========================================================================
    const rollbackResult = await rollbackAction({ auditLogId: archiveResult.auditLog.id, userId: testUser.id });

    assert.equal(rollbackResult.auditLog.reverted, true);
    const restoredRecord = await prisma.emailRecord.findUnique({ where: { id: archiveEmail.id } });
    assert.ok(restoredRecord.labels.includes("INBOX"), "INBOX label must be restored after rollback");
    assert.ok(restoredRecord.labels.includes("UNREAD"), "UNREAD label must be restored after rollback");
    assert.deepEqual(new Set(messageLabels[archiveEmail.id]), new Set(["INBOX", "UNREAD"]), "Gmail-side label state must match restored state");
    console.log("  [3/8] 1-Click Rollback (labels restored in DB and on Gmail side): PASSED");

    // =========================================================================
    // 4. ROLLBACK IDEMPOTENCY: CANNOT RE-REVERT
    // =========================================================================
    await assert.rejects(
      () => rollbackAction({ auditLogId: archiveResult.auditLog.id, userId: testUser.id }),
      /already been reverted/i,
      "rollbackAction must refuse to revert an already-reverted entry"
    );
    console.log("  [4/8] Rollback idempotency (double-revert refused): PASSED");

    // =========================================================================
    // 5. ROLLBACK OWNERSHIP CHECK
    // =========================================================================
    const secondArchive = await executeAction({
      accountId: testAccount.id,
      emailId: archiveEmail.id,
      actionType: "MARK_READ",
      proposalId: (
        await prisma.actionProposal.create({
          data: {
            emailId: archiveEmail.id,
            proposedAction: "MARK_READ",
            reason: "Read status sync",
            confidence: 0.95,
            riskLevel: "SAFE",
            decision: "ALLOW_AUTO",
            status: "PROPOSED",
          },
        })
      ).id,
    });

    await assert.rejects(
      () => rollbackAction({ auditLogId: secondArchive.auditLog.id, userId: "someone-elses-user-id" }),
      /does not belong to user/i,
      "rollbackAction must enforce audit log ownership"
    );
    console.log("  [5/8] Rollback ownership enforcement (cross-user rollback refused): PASSED");

    // =========================================================================
    // 6. EXECUTION GUARD: INELIGIBLE PROPOSAL (REQUIRE_APPROVAL, NOT YET APPROVED)
    // =========================================================================
    const pendingProposal = await prisma.actionProposal.create({
      data: {
        emailId: archiveEmail.id,
        proposedAction: "ARCHIVE",
        reason: "Low confidence",
        confidence: 0.6,
        riskLevel: "SAFE",
        decision: "REQUIRE_APPROVAL",
        status: "PROPOSED",
      },
    });

    await assert.rejects(
      () =>
        executeAction({
          accountId: testAccount.id,
          emailId: archiveEmail.id,
          actionType: "ARCHIVE",
          proposalId: pendingProposal.id,
        }),
      /not eligible for execution/i,
      "executeAction must refuse a proposal that was never approved or auto-cleared"
    );
    console.log("  [6/8] Execution guard (REQUIRE_APPROVAL proposal without approval refused): PASSED");

    // =========================================================================
    // 7. EXECUTION GUARD: HUMAN-APPROVED PATH IS ELIGIBLE
    // =========================================================================
    await prisma.actionProposal.update({ where: { id: pendingProposal.id }, data: { status: "APPROVED" } });
    const approvedResult = await executeAction({
      accountId: testAccount.id,
      emailId: archiveEmail.id,
      actionType: "ARCHIVE",
      proposalId: pendingProposal.id,
    });
    assert.equal(approvedResult.proposal.status, "EXECUTED");
    console.log("  [7/8] Execution guard (human-APPROVED proposal is eligible): PASSED");

    // =========================================================================
    // 8. LABEL ACTION: RESOLVES / CREATES CATEGORY LABEL AND APPLIES IT
    // =========================================================================
    const labelEmail = await prisma.emailRecord.create({
      data: {
        id: `msg-actions-label-${Date.now()}`,
        accountId: testAccount.id,
        threadId: "thread-label",
        sender: "invoices@stripe.com",
        senderDomain: "stripe.com",
        subject: "Your receipt from Acme Inc.",
        snippet: "Payment of $12.00 received.",
        receivedAt: new Date(),
        category: "RECEIPT",
        isProtected: false,
        labels: ["INBOX"],
      },
    });
    const labelProposal = await prisma.actionProposal.create({
      data: {
        emailId: labelEmail.id,
        proposedAction: "LABEL",
        reason: "Tag as receipt",
        confidence: 0.95,
        riskLevel: "SAFE",
        decision: "ALLOW_AUTO",
        status: "PROPOSED",
      },
    });

    const labelResult = await executeAction({
      accountId: testAccount.id,
      emailId: labelEmail.id,
      actionType: "LABEL",
      proposalId: labelProposal.id,
    });

    assert.equal(labelResult.emailRecord.labels.length, 1, "The resolved category label must have been applied");
    assert.match(labelResult.emailRecord.labels[0], /^Label_/, "Applied label must be the created/resolved Gmail label ID");
    console.log("  [8/8] LABEL action (category label resolved/created and applied via Gmail modify): PASSED");

    console.log("\n✅ Subphase 2.3 Test Suite Passed Successfully!\n");
  } finally {
    setClientOverride(null);
    if (testUser) {
      await cleanupTestEntities({
        userIds: [testUser.id],
        accountIds: testAccount ? [testAccount.id] : [],
      });
    }
  }
}

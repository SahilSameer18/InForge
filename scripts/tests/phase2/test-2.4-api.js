import assert from "node:assert/strict";
import prisma from "../../../server/src/lib/prisma.js";
import { startTestServer, createSessionCookie } from "../helpers/http-client.js";
import { createTestUserWithAccount, cleanupTestEntities } from "../helpers/db-fixtures.js";
import { setClientOverride } from "../../../server/src/services/gmail.service.js";

/**
 * Creates a mock stateful Gmail client for intercepting label modifications and retrievals.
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

  return { client, messageLabels };
}

export async function run() {
  console.log("--- Running Test 2.4: Recommendations, Safety Policy & Audit REST API Endpoints ---");

  let testServer;
  let userAlice;
  let accountAlice;
  let userBob;
  let accountBob;
  let aliceCookie;
  let bobCookie;

  try {
    testServer = await startTestServer();
    const { baseUrl } = testServer;

    const aliceFixture = await createTestUserWithAccount({ prefix: "api_alice" });
    userAlice = aliceFixture.user;
    accountAlice = aliceFixture.account;

    const bobFixture = await createTestUserWithAccount({ prefix: "api_bob" });
    userBob = bobFixture.user;
    accountBob = bobFixture.account;

    aliceCookie = createSessionCookie({
      userId: userAlice.id,
      email: userAlice.email,
      activeAccountId: accountAlice.id,
    });

    bobCookie = createSessionCookie({
      userId: userBob.id,
      email: userBob.email,
      activeAccountId: accountBob.id,
    });

    // =========================================================================
    // 1. UNAUTHENTICATED REJECTIONS (401 across endpoints)
    // =========================================================================
    const unauthRecs = await fetch(`${baseUrl}/api/recommendations`);
    assert.equal(unauthRecs.status, 401, "Unauthenticated GET /api/recommendations must be 401");

    const unauthApprove = await fetch(`${baseUrl}/api/recommendations/prop-123/approve`, { method: "POST" });
    assert.equal(unauthApprove.status, 401, "Unauthenticated POST /api/recommendations/:id/approve must be 401");

    const unauthSafety = await fetch(`${baseUrl}/api/safety/policies`);
    assert.equal(unauthSafety.status, 401, "Unauthenticated GET /api/safety/policies must be 401");

    const unauthAudit = await fetch(`${baseUrl}/api/audit`);
    assert.equal(unauthAudit.status, 401, "Unauthenticated GET /api/audit must be 401");
    console.log("  [1/12] Unauthenticated 401 rejections across endpoints: PASSED");

    // =========================================================================
    // 2. SEED ALICE PROPOSALS
    // =========================================================================
    const aliceEmailNewsletter = await prisma.emailRecord.create({
      data: {
        id: `alice_newsletter_${Date.now()}`,
        accountId: accountAlice.id,
        threadId: "th_news_alice",
        sender: "newsletter@substack.com",
        senderDomain: "substack.com",
        subject: "Tech Digest Weekly",
        snippet: "This week in AI...",
        receivedAt: new Date(),
        category: "NEWSLETTER",
        isProtected: false,
        labels: ["INBOX", "UNREAD"],
      },
    });

    const proposalNewsletter = await prisma.actionProposal.create({
      data: {
        emailId: aliceEmailNewsletter.id,
        proposedAction: "ARCHIVE",
        reason: "Low priority newsletter",
        confidence: 0.85,
        riskLevel: "SAFE",
        decision: "REQUIRE_APPROVAL",
        status: "PROPOSED",
      },
    });

    const aliceEmailBank = await prisma.emailRecord.create({
      data: {
        id: `alice_bank_${Date.now()}`,
        accountId: accountAlice.id,
        threadId: "th_bank_alice",
        sender: "security@chase.com",
        senderDomain: "chase.com",
        subject: "Monthly Statement Available",
        snippet: "Your September statement is ready.",
        receivedAt: new Date(),
        category: "PROTECTED",
        protectedCategory: "FINANCIAL",
        isProtected: true,
        labels: ["INBOX", "UNREAD"],
      },
    });

    const proposalBankDeny = await prisma.actionProposal.create({
      data: {
        emailId: aliceEmailBank.id,
        proposedAction: "ARCHIVE",
        reason: "Financial institution alert",
        confidence: 0.99,
        riskLevel: "CRITICAL",
        decision: "DENY",
        status: "PROPOSED",
      },
    });

    // =========================================================================
    // 3. LIST RECOMMENDATIONS FOR ALICE
    // =========================================================================
    const listRes = await fetch(`${baseUrl}/api/recommendations?status=PROPOSED`, {
      headers: { Cookie: aliceCookie },
    });
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.success, true);
    assert.ok(Array.isArray(listBody.data.recommendations));
    const foundIds = listBody.data.recommendations.map((r) => r.id);
    assert.ok(foundIds.includes(proposalNewsletter.id), "Alice must see proposalNewsletter");
    assert.ok(foundIds.includes(proposalBankDeny.id), "Alice must see proposalBankDeny");
    console.log("  [2/12] Authenticated recommendation listing: PASSED");

    // =========================================================================
    // 4. CRITICAL SAFETY GUARD: DENY PROPOSAL APPROVAL IS BLOCKED WITH 403
    // =========================================================================
    const denyApproveRes = await fetch(`${baseUrl}/api/recommendations/${proposalBankDeny.id}/approve`, {
      method: "POST",
      headers: { Cookie: aliceCookie },
    });
    assert.equal(
      denyApproveRes.status,
      403,
      "Attempting to approve a DENY decision proposal MUST return HTTP 403 Forbidden"
    );
    const denyApproveBody = await denyApproveRes.json();
    assert.equal(denyApproveBody.success, false);
    assert.match(denyApproveBody.message, /DENY/i);

    // Verify database state is untouched
    const bankPropCheck = await prisma.actionProposal.findUnique({ where: { id: proposalBankDeny.id } });
    assert.equal(bankPropCheck.status, "PROPOSED", "DENY proposal status must remain PROPOSED");
    console.log("  [3/12] Safety Guard: Approving a DENY proposal rejected with HTTP 403: PASSED");

    // =========================================================================
    // 5. ATOMIC DOUBLE-APPROVAL RACE CONDITION GUARD (HTTP 409)
    // =========================================================================
    const { client: mockClient, messageLabels } = createMockGmailClient({
      [aliceEmailNewsletter.id]: ["INBOX", "UNREAD"],
    });
    setClientOverride(mockClient);

    // Fire 2 simultaneous approval requests on proposalNewsletter
    const [resA, resB] = await Promise.all([
      fetch(`${baseUrl}/api/recommendations/${proposalNewsletter.id}/approve`, {
        method: "POST",
        headers: { Cookie: aliceCookie },
      }),
      fetch(`${baseUrl}/api/recommendations/${proposalNewsletter.id}/approve`, {
        method: "POST",
        headers: { Cookie: aliceCookie },
      }),
    ]);

    const statuses = [resA.status, resB.status].sort();
    assert.deepEqual(
      statuses,
      [200, 409],
      `Exactly one approval must succeed (200) and the second must be rejected with 409 Conflict. Got: ${statuses}`
    );
    console.log("  [4/12] Atomic double-approval race condition guard (HTTP 409): PASSED");

    // =========================================================================
    // 6. PROPOSAL EXECUTION & AUDIT LOG VERIFICATION
    // =========================================================================
    const postApproveRecord = await prisma.emailRecord.findUnique({ where: { id: aliceEmailNewsletter.id } });
    assert.ok(!postApproveRecord.labels.includes("INBOX"), "INBOX label must have been removed");
    const postApproveProposal = await prisma.actionProposal.findUnique({ where: { id: proposalNewsletter.id } });
    assert.equal(postApproveProposal.status, "EXECUTED");

    const auditLogAlice = await prisma.auditLog.findFirst({
      where: { userId: userAlice.id, targetEmailIds: { has: aliceEmailNewsletter.id } },
    });
    assert.ok(auditLogAlice, "AuditLog row must have been created");
    assert.equal(auditLogAlice.actionType, "ARCHIVE");
    assert.equal(auditLogAlice.reverted, false);
    console.log("  [5/12] Proposal approval execution & AuditLog snapshot: PASSED");

    // =========================================================================
    // 7. PROPOSAL REJECTION FLOW & 409 GUARD
    // =========================================================================
    const proposalToReject = await prisma.actionProposal.create({
      data: {
        emailId: aliceEmailBank.id,
        proposedAction: "MARK_READ",
        reason: "Test rejection",
        confidence: 0.7,
        riskLevel: "LOW",
        decision: "REQUIRE_APPROVAL",
        status: "PROPOSED",
      },
    });

    const rejectRes = await fetch(`${baseUrl}/api/recommendations/${proposalToReject.id}/reject`, {
      method: "POST",
      headers: { Cookie: aliceCookie },
    });
    assert.equal(rejectRes.status, 200);
    const rejectBody = await rejectRes.json();
    assert.equal(rejectBody.data.proposal.status, "REJECTED");

    // Attempting to reject again returns 409
    const secondRejectRes = await fetch(`${baseUrl}/api/recommendations/${proposalToReject.id}/reject`, {
      method: "POST",
      headers: { Cookie: aliceCookie },
    });
    assert.equal(secondRejectRes.status, 409, "Double rejection must return HTTP 409 Conflict");
    console.log("  [6/12] Proposal rejection flow and 409 double-reject guard: PASSED");

    // =========================================================================
    // 8. CROSS-TENANT BOUNDARY ISOLATION (Bob cannot access Alice's proposal)
    // =========================================================================
    const crossBobRes = await fetch(`${baseUrl}/api/recommendations/${proposalToReject.id}/reject`, {
      method: "POST",
      headers: { Cookie: bobCookie },
    });
    assert.equal(crossBobRes.status, 404, "Cross-user recommendation rejection must return 404");
    console.log("  [7/12] Cross-tenant proposal boundary isolation (404): PASSED");

    // =========================================================================
    // 9. SAFETY POLICIES: GET DEFAULT SEEDED POLICIES
    // =========================================================================
    const policiesRes = await fetch(`${baseUrl}/api/safety/policies`, {
      headers: { Cookie: aliceCookie },
    });
    assert.equal(policiesRes.status, 200);
    const policiesBody = await policiesRes.json();
    assert.equal(policiesBody.success, true);
    assert.equal(policiesBody.data.policies.length, 5, "Must return 5 default protected categories");
    const categories = policiesBody.data.policies.map((p) => p.category);
    assert.ok(categories.includes("FINANCIAL"));
    assert.ok(categories.includes("SECURITY_ALERT"));
    console.log("  [8/12] Safety policies retrieval & auto-seed: PASSED");

    // =========================================================================
    // 10. SAFETY POLICIES: UPDATE CATEGORY POLICY
    // =========================================================================
    const updatePolicyRes = await fetch(`${baseUrl}/api/safety/policies/FINANCIAL`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Cookie: aliceCookie,
      },
      body: JSON.stringify({
        minConfidence: 0.95,
        allowedActions: ["LABEL", "MARK_READ"],
      }),
    });
    assert.equal(updatePolicyRes.status, 200);
    const updatePolicyBody = await updatePolicyRes.json();
    assert.equal(updatePolicyBody.data.policy.minConfidence, 0.95);
    assert.deepEqual(updatePolicyBody.data.policy.allowedActions, ["LABEL", "MARK_READ"]);
    console.log("  [9/12] Safety policy update: PASSED");

    // =========================================================================
    // 11. RULE 2 INVARIANT: TRASH IS HARD-REJECTED IN ALLOWED ACTIONS
    // =========================================================================
    const trashPolicyRes = await fetch(`${baseUrl}/api/safety/policies/LEGAL`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Cookie: aliceCookie,
      },
      body: JSON.stringify({
        allowedActions: ["LABEL", "TRASH"],
      }),
    });
    assert.equal(trashPolicyRes.status, 400, "Updating policy to allow TRASH must be rejected with 400");
    const trashPolicyBody = await trashPolicyRes.json();
    assert.equal(trashPolicyBody.success, false);
    assert.match(trashPolicyBody.message, /TRASH/i);
    console.log("  [10/12] Rule 2 Invariant: TRASH in allowedActions rejected with HTTP 400: PASSED");

    // =========================================================================
    // 12. AUDIT LOGS LISTING
    // =========================================================================
    const auditListRes = await fetch(`${baseUrl}/api/audit`, {
      headers: { Cookie: aliceCookie },
    });
    assert.equal(auditListRes.status, 200);
    const auditListBody = await auditListRes.json();
    assert.equal(auditListBody.success, true);
    assert.ok(auditListBody.data.auditLogs.length >= 1, "Must list created audit logs");
    assert.equal(auditListBody.data.auditLogs[0].id, auditLogAlice.id);
    console.log("  [11/12] Audit logs listing: PASSED");

    // =========================================================================
    // 13. 1-CLICK ROLLBACK (POST /api/audit/:id/undo) & 409 DOUBLE-UNDO GUARD
    // =========================================================================
    const undoRes = await fetch(`${baseUrl}/api/audit/${auditLogAlice.id}/undo`, {
      method: "POST",
      headers: { Cookie: aliceCookie },
    });
    assert.equal(undoRes.status, 200, "1-Click Undo must return HTTP 200");
    const undoBody = await undoRes.json();
    assert.equal(undoBody.success, true);
    assert.equal(undoBody.data.auditLog.reverted, true);

    // Verify restored labels in DB and Gmail mock
    const revertedEmail = await prisma.emailRecord.findUnique({ where: { id: aliceEmailNewsletter.id } });
    assert.ok(revertedEmail.labels.includes("INBOX"), "INBOX label must be restored in DB");

    // Double undo attempt must return 409 Conflict
    const doubleUndoRes = await fetch(`${baseUrl}/api/audit/${auditLogAlice.id}/undo`, {
      method: "POST",
      headers: { Cookie: aliceCookie },
    });
    assert.equal(doubleUndoRes.status, 409, "Double undo must return HTTP 409 Conflict");
    console.log("  [12/12] 1-Click Rollback & 409 double-undo guard: PASSED");

    console.log("\n✅ Subphase 2.4 Test Suite Passed Successfully!\n");
  } finally {
    setClientOverride(null);
    if (testServer?.server) {
      await new Promise((resolve) => testServer.server.close(resolve));
    }
    const userIds = [userAlice?.id, userBob?.id].filter(Boolean);
    const accountIds = [accountAlice?.id, accountBob?.id].filter(Boolean);
    if (userIds.length > 0) {
      await cleanupTestEntities({ userIds, accountIds });
    }
  }
}

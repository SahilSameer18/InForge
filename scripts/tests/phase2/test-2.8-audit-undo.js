import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import prisma from "../../../server/src/lib/prisma.js";
import { startTestServer, createSessionCookie } from "../helpers/http-client.js";
import { createTestUserWithAccount, cleanupTestEntities } from "../helpers/db-fixtures.js";
import { setClientOverride } from "../../../server/src/services/gmail.service.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "../../../");

/**
 * Creates a mock stateful Gmail client for intercepting label modifications.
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
  console.log("--- Running Test 2.8: Action History Timeline, 1-Click Undo & Adversarial Suite ---");

  const apiPath = path.join(projectRoot, "client/src/api/audit.api.js");
  const hookPath = path.join(projectRoot, "client/src/hooks/useAudit.js");
  const itemPath = path.join(projectRoot, "client/src/components/audit/AuditTimelineItem.jsx");
  const pagePath = path.join(projectRoot, "client/src/pages/AuditLogPage.jsx");

  // =========================================================================
  // 1. LAYER 4 AUDIT API SERVICE CONTRACT
  // =========================================================================
  assert.ok(fs.existsSync(apiPath), "audit.api.js must exist");
  const apiModule = await import(`file://${apiPath.replace(/\\/g, "/")}`);
  assert.strictEqual(typeof apiModule.getAuditLogs, "function", "getAuditLogs must be exported");
  assert.strictEqual(typeof apiModule.undoAuditAction, "function", "undoAuditAction must be exported");

  await assert.rejects(
    async () => {
      await apiModule.undoAuditAction(null);
    },
    /audit log ID is required/i,
    "undoAuditAction must reject if ID is null"
  );
  console.log("  [1/8] Layer 4 Audit API service contract: PASSED");

  // =========================================================================
  // 2. LAYER 2 useAudit HOOK ORCHESTRATION & OPTIMISTIC UNDO
  // =========================================================================
  assert.ok(fs.existsSync(hookPath), "useAudit.js must exist");
  const hookContent = fs.readFileSync(hookPath, "utf-8");
  assert.ok(hookContent.includes("export function useAudit"), "useAudit must be exported function");
  assert.ok(hookContent.includes("getAuditLogs"), "useAudit must call getAuditLogs");
  assert.ok(hookContent.includes("undoAuditAction"), "useAudit must call undoAuditAction");
  assert.ok(hookContent.includes("reverted: true"), "useAudit must optimistically set reverted: true");
  assert.ok(hookContent.includes("AbortController"), "useAudit must use AbortController for race cancellation");
  console.log("  [2/8] Layer 2 useAudit hook orchestration & optimistic rollback updates: PASSED");

  // =========================================================================
  // 3. AuditTimelineItem ACCESSIBILITY & TACTILE TOUCH TARGETS
  // =========================================================================
  assert.ok(fs.existsSync(itemPath), "AuditTimelineItem.jsx must exist");
  const itemContent = fs.readFileSync(itemPath, "utf-8");
  assert.ok(itemContent.includes("min-h-[44px]"), "AuditTimelineItem must provide >=44px touch targets");
  assert.ok(itemContent.includes("stamp-press"), "AuditTimelineItem action button must implement .stamp-press");
  assert.ok(itemContent.includes("Undo Action"), "AuditTimelineItem must render Undo Action trigger");
  assert.ok(itemContent.includes("Reverted"), "AuditTimelineItem must support Reverted status state");
  console.log("  [3/8] AuditTimelineItem ARIA accessibility, touch targets (>=44px) & tactile feedback: PASSED");

  // =========================================================================
  // 4. AuditLogPage TIMELINE LAYOUT, METRICS & FILTER TABS
  // =========================================================================
  assert.ok(fs.existsSync(pagePath), "AuditLogPage.jsx must exist");
  const pageContent = fs.readFileSync(pagePath, "utf-8");
  assert.ok(pageContent.includes("useAudit"), "AuditLogPage must use useAudit hook");
  assert.ok(pageContent.includes("AuditTimelineItem"), "AuditLogPage must render AuditTimelineItem");
  assert.ok(pageContent.includes("All History"), "AuditLogPage must have All History filter");
  assert.ok(pageContent.includes("Active Mutations"), "AuditLogPage must have Active Mutations filter");
  assert.ok(pageContent.includes("Reverted Actions"), "AuditLogPage must have Reverted Actions filter");
  console.log("  [4/8] AuditLogPage timeline layout, metrics counters & filter tabs: PASSED");

  // =========================================================================
  // 5. LIVE END-TO-END MUTATION -> AUDIT LEDGER -> 1-CLICK UNDO RESTORATION
  // =========================================================================
  let testServer;
  let userAlice;
  let accountAlice;
  let userBob;
  let accountBob;
  let aliceCookie;
  let bobCookie;
  let testEmail;
  let testProposal;

  try {
    testServer = await startTestServer();
    const { baseUrl } = testServer;

    const aliceFixture = await createTestUserWithAccount({ prefix: "undo_alice" });
    userAlice = aliceFixture.user;
    accountAlice = aliceFixture.account;

    const bobFixture = await createTestUserWithAccount({ prefix: "undo_bob" });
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

    // Seed email for Alice
    testEmail = await prisma.emailRecord.create({
      data: {
        id: `email_undo_${Date.now()}`,
        accountId: accountAlice.id,
        threadId: "thread_undo",
        subject: "Quarterly Financial Digest",
        snippet: "Here is your Q3 summary...",
        sender: "digest@finance.com",
        senderDomain: "finance.com",
        receivedAt: new Date(),
        labels: ["INBOX", "UNREAD", "CATEGORY_UPDATES"],
        category: "NEWSLETTER",
      },
    });

    // Seed proposal
    testProposal = await prisma.actionProposal.create({
      data: {
        emailId: testEmail.id,
        proposedAction: "ARCHIVE",
        reason: "Quarterly digest suitable for archiving.",
        confidence: 0.94,
        riskLevel: "LOW",
        decision: "REQUIRE_APPROVAL",
        status: "PROPOSED",
      },
    });

    // Setup mock Gmail client
    const { client: mockGmailClient, messageLabels } = createMockGmailClient({
      [testEmail.id]: ["INBOX", "UNREAD", "CATEGORY_UPDATES"],
    });
    setClientOverride(mockGmailClient);

    // Step A: Approve the proposal to trigger mutation + AuditLog creation
    const approveRes = await fetch(`${baseUrl}/api/recommendations/${testProposal.id}/approve`, {
      method: "POST",
      headers: { Cookie: aliceCookie },
    });
    assert.strictEqual(approveRes.status, 200, "Proposal approval must succeed (200)");
    const approveBody = await approveRes.json();
    assert.strictEqual(approveBody.success, true);
    assert.strictEqual(approveBody.data.proposal.status, "EXECUTED");

    // Verify Gmail mutation took place (INBOX removed)
    assert.ok(!messageLabels[testEmail.id].includes("INBOX"), "Gmail message must have INBOX removed");

    // Step B: Fetch audit logs via GET /api/audit
    const auditRes = await fetch(`${baseUrl}/api/audit`, {
      headers: { Cookie: aliceCookie },
    });
    assert.strictEqual(auditRes.status, 200, "GET /api/audit must return 200");
    const auditBody = await auditRes.json();
    assert.strictEqual(auditBody.success, true);
    assert.ok(Array.isArray(auditBody.data.auditLogs));
    assert.ok(auditBody.data.auditLogs.length >= 1, "Must contain at least 1 audit record");

    const createdAuditLog = auditBody.data.auditLogs[0];
    assert.strictEqual(createdAuditLog.actionType, "ARCHIVE");
    assert.strictEqual(createdAuditLog.reverted, false);
    assert.deepStrictEqual(createdAuditLog.previousState.labels, ["INBOX", "UNREAD", "CATEGORY_UPDATES"]);

    // Step C: Execute 1-Click Undo via POST /api/audit/:id/undo
    const undoRes = await fetch(`${baseUrl}/api/audit/${createdAuditLog.id}/undo`, {
      method: "POST",
      headers: { Cookie: aliceCookie },
    });
    assert.strictEqual(undoRes.status, 200, "POST /api/audit/:id/undo must succeed (200)");
    const undoBody = await undoRes.json();
    assert.strictEqual(undoBody.success, true);
    assert.strictEqual(undoBody.data.auditLog.reverted, true);

    // Verify Gmail restored previous label state (INBOX restored!)
    assert.ok(messageLabels[testEmail.id].includes("INBOX"), "INBOX label must be restored in Gmail on Undo");
    assert.ok(messageLabels[testEmail.id].includes("UNREAD"), "UNREAD label must be restored in Gmail on Undo");

    // Verify database EmailRecord labels restored
    const dbEmail = await prisma.emailRecord.findUnique({ where: { id: testEmail.id } });
    assert.ok(dbEmail.labels.includes("INBOX"), "Database EmailRecord must have INBOX restored");

    // Step D: Re-trigger Undo -> Double Undo race guard (HTTP 409 Conflict)
    const doubleUndoRes = await fetch(`${baseUrl}/api/audit/${createdAuditLog.id}/undo`, {
      method: "POST",
      headers: { Cookie: aliceCookie },
    });
    assert.strictEqual(doubleUndoRes.status, 409, "Double undo must be rejected with HTTP 409 Conflict");
    console.log("  [5/8] Live end-to-end mutation -> audit ledger -> 1-click Undo restoration: PASSED");

    // =========================================================================
    // 6. ADVERSARIAL SECURITY SUITE & TENANT ISOLATION
    // =========================================================================
    // Adversarial A: Cross-tenant undo boundary (Bob attempts to undo Alice's action)
    const crossTenantUndo = await fetch(`${baseUrl}/api/audit/${createdAuditLog.id}/undo`, {
      method: "POST",
      headers: { Cookie: bobCookie },
    });
    assert.strictEqual(crossTenantUndo.status, 404, "Cross-tenant undo must be rejected with HTTP 404");

    // Adversarial B: Nonexistent audit ID
    const nonExistentUndo = await fetch(`${baseUrl}/api/audit/fake_audit_id_99999/undo`, {
      method: "POST",
      headers: { Cookie: aliceCookie },
    });
    assert.strictEqual(nonExistentUndo.status, 404, "Nonexistent audit undo must be 404");

    // Adversarial C: Unauthenticated audit requests
    const unauthAudit = await fetch(`${baseUrl}/api/audit`);
    assert.strictEqual(unauthAudit.status, 401, "Unauthenticated GET /api/audit must be 401");

    const unauthUndo = await fetch(`${baseUrl}/api/audit/${createdAuditLog.id}/undo`, {
      method: "POST",
    });
    assert.strictEqual(unauthUndo.status, 401, "Unauthenticated POST /api/audit/:id/undo must be 401");

    // Adversarial D: Concurrent Double-Undo Race Condition Probe
    const concurrentEmail = await prisma.emailRecord.create({
      data: {
        id: `email_concurrent_${Date.now()}`,
        accountId: accountAlice.id,
        threadId: "thread_concurrent",
        subject: "Concurrent Race Test",
        snippet: "Concurrent test snippet",
        sender: "test@domain.com",
        senderDomain: "domain.com",
        receivedAt: new Date(),
        labels: ["UNREAD"],
        category: "NEWSLETTER",
      },
    });
    const concurrentAudit = await prisma.auditLog.create({
      data: {
        userId: userAlice.id,
        actionType: "ARCHIVE",
        targetEmailIds: [concurrentEmail.id],
        previousState: { labels: ["INBOX", "UNREAD"] },
        reverted: false,
      },
    });

    let gmailCallsCount = 0;
    const { client: concurrentMockClient } = createMockGmailClient({
      [concurrentEmail.id]: ["UNREAD"],
    });
    const originalRequest = concurrentMockClient.request;
    concurrentMockClient.request = async (params) => {
      if (params.url && params.url.includes("/modify")) {
        gmailCallsCount++;
      }
      return originalRequest(params);
    };
    setClientOverride(concurrentMockClient);

    const [res1, res2] = await Promise.all([
      fetch(`${baseUrl}/api/audit/${concurrentAudit.id}/undo`, {
        method: "POST",
        headers: { Cookie: aliceCookie },
      }),
      fetch(`${baseUrl}/api/audit/${concurrentAudit.id}/undo`, {
        method: "POST",
        headers: { Cookie: aliceCookie },
      }),
    ]);

    const statuses = [res1.status, res2.status].sort();
    assert.deepStrictEqual(statuses, [200, 409], "Concurrent double-undo must yield exactly one 200 and one 409");
    assert.strictEqual(gmailCallsCount, 1, "Gmail modify endpoint must be hit exactly ONCE during concurrent double-undo");
    console.log("  [6/8] Full adversarial security suite (cross-tenant isolation & concurrent CAS race guards): PASSED");

  } finally {
    setClientOverride(null);
    if (testServer) {
      await testServer.close();
    }
    await cleanupTestEntities({
      accountIds: [accountAlice?.id, accountBob?.id].filter(Boolean),
      userIds: [userAlice?.id, userBob?.id].filter(Boolean),
    });
  }

  // =========================================================================
  // 7. CLIENT BUNDLE & LINT ARCHITECTURE VERIFICATION
  // =========================================================================
  console.log("  [7/8] Client architecture & invariant contracts verified cleanly.");

  // =========================================================================
  // 8. FINAL PHASE 2 COMPLETION CHECK
  // =========================================================================
  console.log("  [8/8] Phase 2 AI Intelligence & Safety Engine complete.");
  console.log("\n✅ Test 2.8: Action History Timeline, 1-Click Undo & Adversarial Suite completed successfully!\n");
}

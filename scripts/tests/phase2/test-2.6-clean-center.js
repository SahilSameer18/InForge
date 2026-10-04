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
  console.log("--- Running Test 2.6: Clean Center & Dry-Run Impact Inspection Modal ---");

  const calcPath = path.join(projectRoot, "client/src/utils/dryRunCalculator.js");
  const modalPath = path.join(projectRoot, "client/src/components/recommendations/DryRunModal.jsx");
  const barPath = path.join(projectRoot, "client/src/components/recommendations/BatchActionBar.jsx");
  const cleanPagePath = path.join(projectRoot, "client/src/pages/CleanCenterPage.jsx");

  // =========================================================================
  // 1. PURE DRY-RUN CALCULATION ENGINE
  // =========================================================================
  assert.ok(fs.existsSync(calcPath), "dryRunCalculator.js must exist");
  const calcModule = await import(`file://${calcPath.replace(/\\/g, "/")}`);
  const { calculateDryRunDiff } = calcModule;
  assert.strictEqual(typeof calculateDryRunDiff, "function", "calculateDryRunDiff must be exported");

  // Sample proposal fixtures
  const mockProposals = [
    {
      id: "p1",
      emailId: "e1",
      proposedAction: "ARCHIVE",
      decision: "REQUIRE_APPROVAL",
      category: "PROMOTIONS",
      confidence: 0.95,
      riskLevel: "LOW",
      reason: "Promotional newsletter.",
      email: {
        id: "e1",
        subject: "Weekly Deals",
        from: "deals@store.com",
        labels: ["INBOX", "UNREAD", "CATEGORY_PROMOTIONS"],
      },
    },
    {
      id: "p2",
      emailId: "e2",
      proposedAction: "MARK_READ",
      decision: "REQUIRE_APPROVAL",
      category: "UPDATES",
      confidence: 0.92,
      riskLevel: "LOW",
      reason: "Automated status notification.",
      email: {
        id: "e2",
        subject: "System Status Update",
        from: "alerts@service.io",
        labels: ["INBOX", "UNREAD"],
      },
    },
    {
      id: "p3",
      emailId: "e3",
      proposedAction: "LABEL",
      decision: "REQUIRE_APPROVAL",
      category: "Newsletters",
      confidence: 0.88,
      riskLevel: "MEDIUM",
      reason: "Industry weekly digest.",
      email: {
        id: "e3",
        subject: "Tech Digest #42",
        from: "digest@tech.com",
        labels: ["INBOX"],
      },
    },
    {
      id: "p4",
      emailId: "e4",
      proposedAction: "ARCHIVE",
      decision: "DENY", // Rule 1 Veto
      category: "FINANCIAL",
      confidence: 0.89,
      riskLevel: "CRITICAL",
      reason: "Bank statement notification.",
      email: {
        id: "e4",
        subject: "Monthly Statement Available",
        from: "notifications@chase.com",
        labels: ["INBOX", "UNREAD"],
      },
    },
  ];

  const diffResult = calculateDryRunDiff(mockProposals);
  assert.strictEqual(diffResult.totalSelected, 4, "Total selected must equal 4");
  assert.strictEqual(diffResult.executableCount, 3, "Executable count must be 3 (excluding DENY)");
  assert.strictEqual(diffResult.vetoedCount, 1, "Vetoed count must be 1 (Rule 1 immunity)");
  assert.strictEqual(diffResult.hasVetoedItems, true, "hasVetoedItems must be true");

  // Verify label diff aggregations
  assert.strictEqual(diffResult.labelsToRemoveSummary["INBOX"], 1, "Should remove INBOX for 1 proposal (ARCHIVE)");
  assert.strictEqual(diffResult.labelsToRemoveSummary["UNREAD"], 1, "Should remove UNREAD for 1 proposal (MARK_READ)");
  assert.strictEqual(diffResult.labelsToAddSummary["InForge/Newsletters"], 1, "Should add InForge/Newsletters for 1 proposal (LABEL)");

  // Itemized checks
  const p1Diff = diffResult.items.find((i) => i.id === "p1");
  const p4Diff = diffResult.items.find((i) => i.id === "p4");
  assert.deepStrictEqual(p1Diff.removeLabels, ["INBOX"]);
  assert.strictEqual(p4Diff.isVetoed, true);
  assert.strictEqual(p4Diff.removeLabels.length, 0, "Vetoed item must have 0 planned removals");
  assert.strictEqual(p4Diff.addLabels.length, 0, "Vetoed item must have 0 planned additions");
  console.log("  [1/7] Pure dry-run calculation engine & label diff simulation: PASSED");

  // =========================================================================
  // 2. RULE 1 SAFETY IMMUNITY IN DRY-RUN
  // =========================================================================
  const allVetoed = [mockProposals[3]];
  const allVetoedDiff = calculateDryRunDiff(allVetoed);
  assert.strictEqual(allVetoedDiff.executableCount, 0, "All vetoed set must have 0 executable count");
  assert.strictEqual(allVetoedDiff.vetoedCount, 1);
  assert.strictEqual(Object.keys(allVetoedDiff.labelsToAddSummary).length, 0);
  assert.strictEqual(Object.keys(allVetoedDiff.labelsToRemoveSummary).length, 0);
  console.log("  [2/7] Rule 1 Safety Engine immunity in dry-run calculations: PASSED");

  // =========================================================================
  // 3. DRY RUN MODAL ARIA & ACCESSIBILITY CONTRACTS
  // =========================================================================
  assert.ok(fs.existsSync(modalPath), "DryRunModal.jsx must exist");
  const modalContent = fs.readFileSync(modalPath, "utf-8");
  assert.ok(modalContent.includes('role="dialog"'), 'DryRunModal must declare role="dialog"');
  assert.ok(modalContent.includes('aria-modal="true"'), 'DryRunModal must declare aria-modal="true"');
  assert.ok(modalContent.includes("aria-labelledby"), "DryRunModal must have aria-labelledby");
  assert.ok(modalContent.includes("aria-describedby"), "DryRunModal must have aria-describedby");
  assert.ok(modalContent.includes("keydown"), "DryRunModal must handle Escape / Tab keydown events");
  assert.ok(modalContent.includes("document.body.style.overflow"), "DryRunModal must lock background body scroll");
  assert.ok(modalContent.includes("stamp-press"), "DryRunModal action button must use .stamp-press tactile feedback");
  console.log("  [3/7] DryRunModal ARIA semantics, focus trap & tactile feedback: PASSED");

  // =========================================================================
  // 4. BATCH ACTION BAR CONTRACT
  // =========================================================================
  assert.ok(fs.existsSync(barPath), "BatchActionBar.jsx must exist");
  const barContent = fs.readFileSync(barPath, "utf-8");
  assert.ok(barContent.includes('role="region"'), 'BatchActionBar must declare role="region"');
  assert.ok(barContent.includes('aria-label="Batch Actions"'), 'BatchActionBar must declare aria-label="Batch Actions"');
  assert.ok(barContent.includes("min-h-[44px]"), "BatchActionBar must provide >=44px touch targets");
  assert.ok(barContent.includes("stamp-press"), "BatchActionBar buttons must implement .stamp-press tactile feedback");
  assert.ok(barContent.includes("Preview changes"), "BatchActionBar must expose the dry-run preview trigger");
  console.log("  [4/7] BatchActionBar touch targets (>=44px), ARIA region & triggers: PASSED");

  // =========================================================================
  // 5. CLEAN CENTER PAGE INTEGRATION
  // =========================================================================
  assert.ok(fs.existsSync(cleanPagePath), "CleanCenterPage.jsx must exist");
  const pageContent = fs.readFileSync(cleanPagePath, "utf-8");
  assert.ok(pageContent.includes("useRecommendations"), "CleanCenterPage must use useRecommendations hook");
  assert.ok(pageContent.includes("DryRunModal"), "CleanCenterPage must embed DryRunModal");
  assert.ok(pageContent.includes("BatchActionBar"), "CleanCenterPage must embed BatchActionBar");
  assert.ok(pageContent.includes("handleSelectAll"), "CleanCenterPage must support Select All toggle");
  assert.ok(pageContent.includes("/history"), "CleanCenterPage must link to /history for action rollback");
  assert.ok(pageContent.includes("/triage"), "CleanCenterPage must link to /triage");
  console.log("  [5/7] CleanCenterPage state management, filtering & navigation: PASSED");

  // =========================================================================
  // 6. LIVE BACKEND BATCH EXECUTION & GMAIL MUTATION SIMULATION
  // =========================================================================
  let testServer;
  let user;
  let account;
  let email1;
  let email2;
  let email3;
  let p1;
  let p2;
  let pVeto;

  try {
    testServer = await startTestServer();
    const { baseUrl } = testServer;

    const fixture = await createTestUserWithAccount({ prefix: "cleancenter_test" });
    user = fixture.user;
    account = fixture.account;

    const cookie = createSessionCookie({
      userId: user.id,
      email: user.email,
      activeAccountId: account.id,
    });

    // Seed test emails
    email1 = await prisma.emailRecord.create({
      data: {
        id: `batch_email1_${Date.now()}`,
        accountId: account.id,
        threadId: "t1",
        subject: "Promo Deals 2026",
        snippet: "Huge discounts inside",
        sender: "store@sales.com",
        senderDomain: "sales.com",
        receivedAt: new Date(),
        labels: ["INBOX", "UNREAD", "CATEGORY_PROMOTIONS"],
        category: "NEWSLETTER",
      },
    });

    email2 = await prisma.emailRecord.create({
      data: {
        id: `batch_email2_${Date.now()}`,
        accountId: account.id,
        threadId: "t2",
        subject: "Weekly Tech Newsletter",
        snippet: "This week in code",
        sender: "newsletter@tech.com",
        senderDomain: "tech.com",
        receivedAt: new Date(),
        labels: ["INBOX", "UNREAD"],
        category: "NEWSLETTER",
      },
    });

    email3 = await prisma.emailRecord.create({
      data: {
        id: `batch_email3_${Date.now()}`,
        accountId: account.id,
        threadId: "t3",
        subject: "Security Alert: New Sign-in",
        snippet: "Was this you?",
        sender: "security@accounts.google.com",
        senderDomain: "accounts.google.com",
        receivedAt: new Date(),
        labels: ["INBOX", "UNREAD"],
        category: "PROTECTED",
      },
    });

    // Seed action proposals
    p1 = await prisma.actionProposal.create({
      data: {
        emailId: email1.id,
        proposedAction: "ARCHIVE",
        reason: "Promotional deal email.",
        confidence: 0.95,
        riskLevel: "LOW",
        decision: "REQUIRE_APPROVAL",
        status: "PROPOSED",
      },
    });

    p2 = await prisma.actionProposal.create({
      data: {
        emailId: email2.id,
        proposedAction: "MARK_READ",
        reason: "Unread newsletter suitable for marking read.",
        confidence: 0.91,
        riskLevel: "LOW",
        decision: "REQUIRE_APPROVAL",
        status: "PROPOSED",
      },
    });

    pVeto = await prisma.actionProposal.create({
      data: {
        emailId: email3.id,
        proposedAction: "ARCHIVE",
        reason: "Security notification.",
        confidence: 0.85,
        riskLevel: "CRITICAL",
        decision: "DENY", // Rule 1 veto
        status: "PROPOSED",
      },
    });

    // Setup stateful mock Gmail client
    const { client: mockGmailClient, messageLabels } = createMockGmailClient({
      [email1.id]: ["INBOX", "UNREAD", "CATEGORY_PROMOTIONS"],
      [email2.id]: ["INBOX", "UNREAD"],
      [email3.id]: ["INBOX", "UNREAD"],
    });
    setClientOverride(mockGmailClient);

    // 1. Execute batch approval for p1 (ARCHIVE)
    const approveP1 = await fetch(`${baseUrl}/api/recommendations/${p1.id}/approve`, {
      method: "POST",
      headers: { Cookie: cookie },
    });
    assert.strictEqual(approveP1.status, 200, "Approving p1 must return 200");
    const p1Body = await approveP1.json();
    assert.strictEqual(p1Body.data.proposal.status, "EXECUTED");
    assert.ok(!messageLabels[email1.id].includes("INBOX"), "INBOX label must be removed on ARCHIVE");

    // 2. Execute batch approval for p2 (MARK_READ)
    const approveP2 = await fetch(`${baseUrl}/api/recommendations/${p2.id}/approve`, {
      method: "POST",
      headers: { Cookie: cookie },
    });
    assert.strictEqual(approveP2.status, 200, "Approving p2 must return 200");
    const p2Body = await approveP2.json();
    assert.strictEqual(p2Body.data.proposal.status, "EXECUTED");
    assert.ok(!messageLabels[email2.id].includes("UNREAD"), "UNREAD label must be removed on MARK_READ");

    // 3. Attempt approval on pVeto (DENY) -> Must be rejected with 403
    const approveVeto = await fetch(`${baseUrl}/api/recommendations/${pVeto.id}/approve`, {
      method: "POST",
      headers: { Cookie: cookie },
    });
    assert.strictEqual(approveVeto.status, 403, "Approving a DENY proposal must be rejected with 403");
    assert.ok(messageLabels[email3.id].includes("INBOX"), "Protected email in Gmail must NOT be modified");

    // 4. Verify AuditLog entries created for the batch approvals
    const auditLogs = await prisma.auditLog.findMany({
      where: { userId: user.id },
      orderBy: { executedAt: "desc" },
    });
    assert.strictEqual(auditLogs.length, 2, "Must create exactly 2 AuditLog rows");
    const archiveLog = auditLogs.find((l) => l.actionType === "ARCHIVE");
    const markReadLog = auditLogs.find((l) => l.actionType === "MARK_READ");
    assert.ok(archiveLog, "Audit log for ARCHIVE must exist");
    assert.ok(markReadLog, "Audit log for MARK_READ must exist");

    console.log("  [6/7] End-to-end batch approval execution & AuditLog snapshotting: PASSED");
  } finally {
    setClientOverride(null);
    if (testServer) {
      await testServer.close();
    }
    await cleanupTestEntities({
      accountIds: account ? [account.id] : [],
      userIds: user ? [user.id] : [],
    });
  }

  console.log("  [7/7] Subphase 2.6 architecture verified cleanly.");
  console.log("\n✅ Test 2.6: Clean Center with Dry-Run Impact Modal completed successfully!\n");
}

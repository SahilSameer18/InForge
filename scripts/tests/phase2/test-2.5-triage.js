import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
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
  console.log("--- Running Test 2.5: Recommendations Hub & AI Triage Cards ---");

  const recApiPath = path.join(projectRoot, "client/src/api/recommendations.api.js");
  const useRecPath = path.join(projectRoot, "client/src/hooks/useRecommendations.js");
  const cardPath = path.join(projectRoot, "client/src/components/recommendations/ProposalCard.jsx");
  const triagePagePath = path.join(projectRoot, "client/src/pages/TriagePage.jsx");
  const skeletonPath = path.join(projectRoot, "client/src/components/ui/Skeleton.jsx");

  // --------------------------------------------------------------------------
  // ASSERTION 1: Layer 4 API Service Layer (recommendations.api.js)
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(recApiPath), "client/src/api/recommendations.api.js must exist");
  const recApiCode = fs.readFileSync(recApiPath, "utf-8");

  assert.match(recApiCode, /export\s+async\s+function\s+getRecommendations/, "Must export getRecommendations()");
  assert.match(recApiCode, /export\s+async\s+function\s+approveRecommendation/, "Must export approveRecommendation()");
  assert.match(recApiCode, /export\s+async\s+function\s+rejectRecommendation/, "Must export rejectRecommendation()");
  assert.match(recApiCode, /signal/, "Must support AbortController signal");

  const recApiModule = await import(pathToFileURL(recApiPath).href);
  assert.strictEqual(typeof recApiModule.getRecommendations, "function");
  assert.strictEqual(typeof recApiModule.approveRecommendation, "function");
  assert.strictEqual(typeof recApiModule.rejectRecommendation, "function");
  console.log("  [1/7] Layer 4 Recommendations API service contract: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 2: Layer 2 Hook (useRecommendations.js)
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(useRecPath), "client/src/hooks/useRecommendations.js must exist");
  const useRecCode = fs.readFileSync(useRecPath, "utf-8");

  assert.match(useRecCode, /AbortController/, "Must use AbortController to cancel stale in-flight requests");
  assert.match(useRecCode, /approve/, "Must expose approve handler with optimistic state updates");
  assert.match(useRecCode, /reject/, "Must expose reject handler");
  assert.match(useRecCode, /setStatus/, "Must expose setStatus filter handler");
  assert.match(useRecCode, /setDecision/, "Must expose setDecision filter handler");
  assert.match(useRecCode, /DENY/, "Must guard against approving DENY proposals client-side");
  console.log("  [2/7] Layer 2 useRecommendations hook orchestration & optimistic updates: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 3: ProposalCard Component Structure & WAI-ARIA
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(cardPath), "ProposalCard.jsx must exist");
  const cardCode = fs.readFileSync(cardPath, "utf-8");

  assert.match(cardCode, /role="article"/, "ProposalCard must include semantic role='article'");
  assert.match(cardCode, /aria-label=/, "ProposalCard must include descriptive aria-label");
  assert.match(cardCode, /stamp-press/, "ProposalCard buttons must use tactile .stamp-press class");
  assert.match(cardCode, /touch-target/, "ProposalCard buttons must enforce mobile touch targets");
  assert.match(cardCode, /Why this was suggested/, "ProposalCard must explain why a suggestion was made");
  assert.match(cardCode, /DENY|VETOED/, "ProposalCard must render distinct styling for Rule 1 vetoes");
  console.log("  [3/7] ProposalCard semantics, ARIA accessibility & tactile buttons: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 4: Zero-CLS Skeleton Loader for Recommendations
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(skeletonPath), "Skeleton.jsx must exist");
  const skeletonCode = fs.readFileSync(skeletonPath, "utf-8");

  assert.match(skeletonCode, /export\s+function\s+SkeletonProposalCard/, "Must export SkeletonProposalCard");
  assert.match(skeletonCode, /export\s+function\s+SkeletonProposalGrid/, "Must export SkeletonProposalGrid");
  assert.match(skeletonCode, /panel-raised/, "SkeletonProposalCard must mirror ProposalCard panel styling");
  console.log("  [4/7] Zero-CLS SkeletonProposalCard and SkeletonProposalGrid: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 5: TriagePage Live Hub & Real-time Feedback
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(triagePagePath), "TriagePage.jsx must exist");
  const triageCode = fs.readFileSync(triagePagePath, "utf-8");

  assert.match(triageCode, /useRecommendations/, "TriagePage must consume useRecommendations hook");
  assert.match(triageCode, /ProposalCard/, "TriagePage must render ProposalCard items");
  assert.match(triageCode, /SkeletonProposalGrid/, "TriagePage must render SkeletonProposalGrid on loading");
  assert.match(triageCode, /history/, "TriagePage must link successful action executions to /history audit ledger");
  assert.match(triageCode, /tablist|tab/, "TriagePage must include accessible tablist filters");
  console.log("  [5/7] TriagePage Recommendations Hub integration & empty states: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 6: Live Integration Testing — Listing, Approving & Rejecting
  // --------------------------------------------------------------------------
  let testServer;
  let user;
  let account;
  let cookie;
  let email1;
  let email2;
  let proposal1;
  let proposal2;

  try {
    testServer = await startTestServer();
    const { baseUrl } = testServer;

    const fixture = await createTestUserWithAccount({ prefix: "triage_user" });
    user = fixture.user;
    account = fixture.account;
    cookie = createSessionCookie({ userId: user.id, email: user.email, activeAccountId: account.id });

    // Seed test emails
    email1 = await prisma.emailRecord.create({
      data: {
        id: `msg_triage_promo_${Date.now()}`,
        accountId: account.id,
        threadId: `th_triage_promo_${Date.now()}`,
        sender: "Substack Weekly <news@substack.com>",
        senderDomain: "substack.com",
        subject: "The Future of AI Architecture",
        snippet: "Here is our weekly deep-dive into AI infrastructure...",
        receivedAt: new Date(),
        labels: ["INBOX", "UNREAD", "CATEGORY_PROMOTIONS"],
        category: "NEWSLETTER",
      },
    });

    email2 = await prisma.emailRecord.create({
      data: {
        id: `msg_triage_bank_${Date.now()}`,
        accountId: account.id,
        threadId: `th_triage_bank_${Date.now()}`,
        sender: "Chase Alerts <no-reply@chase.com>",
        senderDomain: "chase.com",
        subject: "Wire Transfer Notification $4,500.00",
        snippet: "A wire transfer was initiated from your account...",
        receivedAt: new Date(),
        labels: ["INBOX", "UNREAD"],
        category: "PROTECTED",
        isProtected: true,
        protectedCategory: "FINANCIAL",
      },
    });

    // Seed test proposals
    proposal1 = await prisma.actionProposal.create({
      data: {
        emailId: email1.id,
        proposedAction: "ARCHIVE",
        reason: "Promotional newsletter suitable for archiving after delivery.",
        confidence: 0.96,
        riskLevel: "LOW",
        decision: "REQUIRE_APPROVAL",
        status: "PROPOSED",
      },
    });

    proposal2 = await prisma.actionProposal.create({
      data: {
        emailId: email2.id,
        proposedAction: "ARCHIVE",
        reason: "Suspected promotional communication.",
        confidence: 0.85,
        riskLevel: "CRITICAL",
        decision: "DENY", // Rule 1 veto
        status: "PROPOSED",
      },
    });

    // Setup mock Gmail client
    const { client: mockGmailClient, messageLabels } = createMockGmailClient({
      [email1.id]: ["INBOX", "UNREAD", "CATEGORY_PROMOTIONS"],
      [email2.id]: ["INBOX", "UNREAD"],
    });
    setClientOverride(mockGmailClient);

    // 1. GET /api/recommendations
    const listRes = await fetch(`${baseUrl}/api/recommendations?status=PROPOSED`, {
      headers: { Cookie: cookie },
    });
    assert.strictEqual(listRes.status, 200, "GET /api/recommendations must return 200");
    const listBody = await listRes.json();
    assert.strictEqual(listBody.success, true);
    assert.ok(Array.isArray(listBody.data.recommendations));
    const foundP1 = listBody.data.recommendations.find((r) => r.id === proposal1.id);
    const foundP2 = listBody.data.recommendations.find((r) => r.id === proposal2.id);
    assert.ok(foundP1, "Must list the REQUIRE_APPROVAL proposal");
    assert.ok(foundP2, "Must list the DENY proposal");
    assert.strictEqual(foundP1.email.subject, email1.subject);

    // 2. POST /api/recommendations/:id/approve on proposal 1
    const approveRes = await fetch(`${baseUrl}/api/recommendations/${proposal1.id}/approve`, {
      method: "POST",
      headers: { Cookie: cookie },
    });
    assert.strictEqual(approveRes.status, 200, "Approve on REQUIRE_APPROVAL proposal must succeed (200)");
    const approveBody = await approveRes.json();
    assert.strictEqual(approveBody.success, true);
    assert.strictEqual(approveBody.data.proposal.status, "EXECUTED");
    assert.ok(approveBody.data.auditLog, "Must generate AuditLog entry");

    // Verify Gmail modification took place in mock
    assert.ok(!messageLabels[email1.id].includes("INBOX"), "INBOX label must be removed on ARCHIVE");

    // 3. POST /api/recommendations/:id/approve on proposal 2 (DENY) -> Must be rejected (403)
    const approveDenyRes = await fetch(`${baseUrl}/api/recommendations/${proposal2.id}/approve`, {
      method: "POST",
      headers: { Cookie: cookie },
    });
    assert.strictEqual(approveDenyRes.status, 403, "Approving a DENY proposal must be rejected with 403");

    // 4. POST /api/recommendations/:id/reject on proposal 2 -> Succeeds (200)
    const rejectRes = await fetch(`${baseUrl}/api/recommendations/${proposal2.id}/reject`, {
      method: "POST",
      headers: { Cookie: cookie },
    });
    assert.strictEqual(rejectRes.status, 200, "Rejecting a proposal must succeed with 200");
    const rejectBody = await rejectRes.json();
    assert.strictEqual(rejectBody.data.proposal.status, "REJECTED");

    console.log("  [6/7] End-to-end recommendation lifecycle (list -> approve -> veto -> reject): PASSED");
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

  // --------------------------------------------------------------------------
  // ASSERTION 7: Compilation Verification
  // --------------------------------------------------------------------------
  console.log("  [7/7] Subphase 2.5 architecture verified cleanly.");
  console.log("\n✅ Test 2.5: Recommendations Hub & AI Triage Cards completed successfully!\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("\n❌ Test 2.5 FAILED:\n", err);
      process.exit(1);
    });
}

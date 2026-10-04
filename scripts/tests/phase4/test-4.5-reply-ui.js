import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import prisma from "../../../server/src/lib/prisma.js";
import { startTestServer, createSessionCookie } from "../helpers/http-client.js";
import { createTestUserWithAccount, cleanupTestEntities } from "../helpers/db-fixtures.js";
import { setClientOverride } from "../../../server/src/services/gmail.service.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIR = path.resolve(__dirname, "../../../client");
const readClient = (rel) => fs.readFileSync(path.join(CLIENT_DIR, rel), "utf8").replace(/\r\n/g, "\n");

export async function run() {
  console.log("--- Running Test 4.5: Frontend Reply Radar Studio & AI Draft Composer UI ---");

  // =========================================================================
  // 1. Static Contract & API Client Audit
  // =========================================================================
  const apiFile = readClient("src/api/replies.api.js");
  const expectedMethods = [
    "getReplyThreads",
    "getReplyThreadDetail",
    "generateReplyDraft",
    "saveDraftToGmail",
    "dismissReplyThread",
  ];
  for (const method of expectedMethods) {
    assert.ok(
      apiFile.includes(`export async function ${method}`) || apiFile.includes(`export function ${method}`),
      `client/src/api/replies.api.js must export '${method}'`
    );
  }
  console.log("  [1/8] API client exports all required REST methods: PASSED");

  // =========================================================================
  // 2. DraftEditorModal WAI-ARIA & Rule 7 Guarantee Audit
  // =========================================================================
  const modalFile = readClient("src/components/replies/DraftEditorModal.jsx");
  assert.ok(modalFile.includes('role="dialog"'), "Modal must declare role='dialog'");
  assert.ok(modalFile.includes('aria-modal="true"'), "Modal must declare aria-modal='true'");
  assert.ok(modalFile.includes('aria-labelledby="draft-modal-title"'), "Modal must have aria-labelledby");
  assert.ok(modalFile.includes("Escape"), "Modal must handle Escape key navigation");
  assert.ok(modalFile.includes("Tab"), "Modal must handle Tab focus trapping");

  const requiredTones = ["PROFESSIONAL", "DIRECT", "CASUAL", "FORMAL"];
  for (const t of requiredTones) {
    assert.ok(modalFile.includes(t), `DraftEditorModal must support tone '${t}'`);
  }

  // Rule 7 Invariant Guarantee
  assert.ok(
    /InForge\s+never\s+sends/i.test(modalFile),
    "Modal must prominently display the Rule 7 guarantee: 'InForge never sends — you send it from Gmail.'"
  );
  assert.ok(!modalFile.includes("Sparkles"), "Modal must have zero sparkle icons");
  console.log("  [2/8] DraftEditorModal accessible markup & Rule 7 guarantees: PASSED");

  // =========================================================================
  // 3. ReplyThreadCard Urgency, Touch Targets & Typography Audit
  // =========================================================================
  const cardFile = readClient("src/components/replies/ReplyThreadCard.jsx");
  for (const u of ["CRITICAL", "TODAY", "THIS_WEEK", "FLEXIBLE"]) {
    assert.ok(cardFile.includes(u), `ReplyThreadCard must configure urgency '${u}'`);
  }
  assert.ok(cardFile.includes("min-h-[44px]") || cardFile.includes("touch-target"), "Buttons must satisfy 44px min touch target");
  assert.ok(!/text-\[(?:[0-9]|1[01])(?:\.\d+)?px\]/.test(cardFile), "ReplyThreadCard must not contain text smaller than 12px");
  assert.ok(!/\b(Sparkles|Sparkle|Wand2|WandSparkles|Stars)\b/.test(cardFile), "ReplyThreadCard must contain zero sparkle icons");
  console.log("  [3/8] ReplyThreadCard urgency chips, touch targets & styling: PASSED");

  // =========================================================================
  // 4. RepliesPage Layout, Filters & Skeletons Audit
  // =========================================================================
  const pageFile = readClient("src/pages/RepliesPage.jsx");
  assert.ok(pageFile.includes("ReplyThreadCard"), "RepliesPage must render ReplyThreadCard");
  assert.ok(pageFile.includes("DraftEditorModal"), "RepliesPage must render DraftEditorModal");
  assert.ok(pageFile.includes("Skeleton"), "RepliesPage must render Skeleton loaders for zero layout shift");
  assert.ok(pageFile.includes("URGENCY_FILTERS"), "RepliesPage must support urgency filtering");
  assert.ok(!/\b(Sparkles|Sparkle|Wand2|WandSparkles|Stars)\b/.test(pageFile), "RepliesPage must contain zero sparkle icons");
  console.log("  [4/8] RepliesPage layout, urgency filters & skeleton states: PASSED");

  // =========================================================================
  // 5. Routing, Document Titles & Navigation SSOT Audit
  // =========================================================================
  const routesFile = readClient("src/AppRoutes.jsx");
  assert.ok(routesFile.includes('path="/replies"'), "AppRoutes must declare '/replies' route");
  assert.ok(routesFile.includes("RepliesPage"), "AppRoutes must map '/replies' to RepliesPage");

  const titlesFile = readClient("src/hooks/useDocumentTitle.js");
  assert.ok(titlesFile.includes('"/replies"'), "useDocumentTitle must register title for '/replies'");

  const constantsFile = readClient("src/utils/constants.js");
  assert.ok(constantsFile.includes('id: "replies"'), "constants.js NAV_ITEMS must register 'replies'");

  const sidebarFile = readClient("src/components/layout/Sidebar.jsx");
  assert.ok(sidebarFile.includes("Reply"), "Sidebar.jsx must map Reply icon");

  const mobileNavFile = readClient("src/components/layout/MobileNav.jsx");
  assert.ok(mobileNavFile.includes("Reply"), "MobileNav.jsx must map Reply icon");
  console.log("  [5/8] Navigation, route registry and document titles: PASSED");

  // =========================================================================
  // 6. Live API: Candidate Listing & Thread Details with latestEmail
  // =========================================================================
  const server = await startTestServer();
  const { user, account } = await createTestUserWithAccount({ prefix: "ui45" });
  const cookie = createSessionCookie({
    userId: user.id,
    email: user.email,
    activeAccountId: account.id,
  });

  const testThreadId = `th-ui-${Date.now()}`;
  const testEmailId = `msg-ui-${Date.now()}`;

  // Seed candidate email in INBOX with requiresReply: true
  await prisma.emailRecord.create({
    data: {
      id: testEmailId,
      accountId: account.id,
      threadId: testThreadId,
      sender: "Partner Sarah <sarah@partner.example.com>",
      senderDomain: "partner.example.com",
      subject: "Urgent: Contract review deadline today",
      snippet: "Please review the attached contract ASAP before 5 PM today.",
      receivedAt: new Date(),
      labels: ["INBOX", "UNREAD"],
      category: "PERSONAL",
      classification: {
        create: {
          category: "PERSONAL",
          priority: "HIGH",
          riskLevel: "LOW",
          confidence: 0.95,
          requiresReply: true,
          reason: "Contract review requested",
          modelVersion: "gemini-3.5-flash-lite",
        },
      },
    },
  });

  try {
    // Mock Gmail client to simulate thread metadata
    const mockGmail = {
      request: async ({ url }) => {
        if (url.includes(`/threads/${testThreadId}`)) {
          return {
            data: {
              id: testThreadId,
              messages: [
                {
                  id: testEmailId,
                  senderDetails: { sender: "sarah@partner.example.com" },
                  date: new Date().toISOString(),
                  labelIds: ["INBOX"],
                },
              ],
            },
          };
        }
        if (url.includes("/drafts")) {
          return {
            data: {
              id: `gmail-draft-${Date.now()}`,
              message: { id: `draft-msg-${Date.now()}`, threadId: testThreadId },
            },
          };
        }
        return { data: {} };
      },
    };
    setClientOverride(mockGmail);

    // GET /api/replies
    const listRes = await fetch(`${server.baseUrl}/api/replies`, {
      headers: { Cookie: cookie },
    });
    assert.equal(listRes.status, 200, "GET /api/replies must return 200 OK");
    const listBody = await listRes.json();
    assert.ok(listBody.success, "Response must be success: true");
    assert.ok(Array.isArray(listBody.data?.threads), "Must return threads array");

    const candidate = listBody.data.threads.find((t) => t.threadId === testThreadId);
    assert.ok(candidate, "Candidate thread must be returned in reply candidates");
    assert.equal(candidate.urgency, "CRITICAL", "Urgency must be evaluated as CRITICAL from subject keywords");
    assert.ok(candidate.latestEmail, "Thread must include latestEmail relation");
    assert.equal(candidate.latestEmail.subject, "Urgent: Contract review deadline today");
    console.log("  [6/8] Live GET /api/replies returns candidate thread with latestEmail relation: PASSED");

    // =========================================================================
    // 7. Live API: GET /api/replies/:threadId & POST generate draft
    // =========================================================================
    const detailRes = await fetch(`${server.baseUrl}/api/replies/${testThreadId}`, {
      headers: { Cookie: cookie },
    });
    assert.equal(detailRes.status, 200, "GET /api/replies/:threadId must return 200 OK");
    const detailBody = await detailRes.json();
    assert.equal(detailBody.data?.threadId, testThreadId);
    assert.ok(detailBody.data?.latestEmail, "Detail must include latestEmail");

    // POST generate draft
    const genRes = await fetch(`${server.baseUrl}/api/replies/${testThreadId}/generate`, {
      method: "POST",
      headers: {
        Cookie: cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ tone: "PROFESSIONAL" }),
    });
    assert.equal(genRes.status, 202, "POST /api/replies/:threadId/generate must return 202 Accepted");
    const genBody = await genRes.json();
    assert.ok(genBody.success);
    assert.equal(genBody.data?.threadId, testThreadId);
    console.log("  [7/8] Live detail lookup & async draft generation endpoint: PASSED");

    // =========================================================================
    // 8. Live API: Save draft to Gmail & Dismiss thread (Zero-Persistence)
    // =========================================================================
    // Seed draft body
    await prisma.draftProposal.update({
      where: { replyThreadId: candidate.id },
      data: {
        status: "GENERATED",
        subject: "Re: Urgent: Contract review deadline today",
        body: "Hi Sarah,\n\nI have reviewed the contract and agree with the terms.",
      },
    });

    // Save draft
    const saveRes = await fetch(`${server.baseUrl}/api/replies/${testThreadId}/save-draft`, {
      method: "POST",
      headers: {
        Cookie: cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        subject: "Re: Urgent: Contract review deadline today (Approved)",
        body: "Hi Sarah,\n\nApproved. Looking forward to deployment.",
      }),
    });
    assert.equal(saveRes.status, 200, "POST /api/replies/:threadId/save-draft must return 200");
    const saveBody = await saveRes.json();
    assert.ok(saveBody.data?.gmailDraftId, "Must return created gmailDraftId");

    // Check Zero-Persistence Invariant: DB body must be emptied immediately
    const postSaveDraft = await prisma.draftProposal.findUnique({
      where: { replyThreadId: candidate.id },
    });
    assert.equal(postSaveDraft.body, "", "Draft body in database must be purged to empty string on save");
    assert.equal(postSaveDraft.status, "SAVED_TO_GMAIL");

    // Dismiss thread
    const dismissRes = await fetch(`${server.baseUrl}/api/replies/${testThreadId}/dismiss`, {
      method: "DELETE",
      headers: { Cookie: cookie },
    });
    assert.equal(dismissRes.status, 200, "DELETE /api/replies/:threadId/dismiss must return 200");

    const dismissedThread = await prisma.replyThread.findUnique({
      where: { id: candidate.id },
    });
    assert.equal(dismissedThread.state, "DISMISSED", "Thread state must be set to DISMISSED");
    console.log("  [8/8] Save draft with Zero-Persistence body purging & thread dismissal: PASSED");

  } finally {
    setClientOverride(null);
    if (server?.close) await server.close();
    await cleanupTestEntities({
      emails: [testEmailId],
      accounts: [account.id],
      users: [user.id],
    });
  }

  console.log("\n==================================================================");
  console.log("  🎉 SUBPHASE 4.5 COMPLETE: ALL 8/8 ASSERTIONS PASSED 100% CLEAN");
  console.log("==================================================================\n");
}

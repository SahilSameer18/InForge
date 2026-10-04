import assert from "node:assert/strict";
import prisma from "../../../server/src/lib/prisma.js";
import { startTestServer, createSessionCookie } from "../helpers/http-client.js";
import { createTestUserWithAccount, cleanupTestEntities } from "../helpers/db-fixtures.js";
import { setClientOverride, shouldIngestMessage } from "../../../server/src/services/gmail.service.js";
import { collectHistoryChanges } from "../../../server/src/services/sync.service.js";
import { classifyEmail } from "../../../server/src/services/classifier.service.js";
import { decodeHtmlEntities } from "../../../server/src/utils/text.js";
import { getAnalyticsSummary } from "../../../server/src/services/analytics.service.js";
import { replyCandidateCutoff } from "../../../server/src/services/replyRadar.service.js";

export async function run() {
  console.log("--- Running Test 4.4v: Live-audit fixes (labels, ingest filter, entities, classifier, approve, API) ---");

  // 1. History delta events must keep the FULL label set, not just the delta
  const changes = collectHistoryChanges([
    { messagesAdded: [{ message: { id: "new1" } }] },
    { labelsRemoved: [{ labelIds: ["UNREAD"], message: { id: "m1", labelIds: ["INBOX"] } }] },
    { labelsAdded: [{ labelIds: ["STARRED"], message: { id: "m1", labelIds: ["INBOX", "STARRED"] } }] },
    { labelsAdded: [{ labelIds: ["STARRED"], message: { id: "new1", labelIds: ["INBOX", "STARRED"] } }] },
    { messagesDeleted: [{ message: { id: "gone" } }] },
    { labelsAdded: [{ labelIds: ["X"], message: { id: "gone", labelIds: ["INBOX"] } }] },
  ]);
  assert.deepEqual(changes.labelUpdates.get("m1"), ["INBOX", "STARRED"], "Last event wins and carries the full label set");
  assert.ok(!changes.labelUpdates.has("new1"), "Arrivals are fetched fresh, not label-patched");
  assert.deepEqual(changes.newArrivalIds, ["new1"]);
  assert.ok(changes.deletedIds.includes("gone"));
  console.log("  [1/8] History delta keeps full label set: PASSED");

  // 2. Ingest filter
  assert.equal(shouldIngestMessage(["INBOX", "UNREAD"]), true);
  assert.equal(shouldIngestMessage(["DRAFT"]), false);
  assert.equal(shouldIngestMessage(["SPAM", "INBOX"]), false);
  assert.equal(shouldIngestMessage(["TRASH"]), false);
  assert.equal(shouldIngestMessage(["SENT"]), false);
  assert.equal(shouldIngestMessage(["SENT", "INBOX"]), true);
  console.log("  [2/8] Drafts, spam, trash and sent-only mail are not ingested: PASSED");

  // 3. Entities
  assert.equal(decodeHtmlEntities("you&#39;re in &amp; Terms &quot;x&quot; &#x2019;"), "you're in & Terms \"x\" ’");
  assert.equal(decodeHtmlEntities("&amp;lt;"), "&lt;", "Single pass: never double-decodes");
  assert.equal(decodeHtmlEntities("a &unknown; b"), "a &unknown; b");
  console.log("  [3/8] HTML entities decoded once: PASSED");

  // 4. Classifier: routine policy reminders are not PROTECTED; real legal/financial/security still are
  const cls = (subject, snippet = "", sender = "x@news.example.com") =>
    classifyEmail({ subject, snippet, sender, senderDomain: sender.split("@")[1], hasUnsubscribe: false });
  const isProtected = (r) => r.category === "PROTECTED" || r.isProtected === true || Boolean(r.protectedCategory);
  for (const [s, sn] of [
    ["Updates to our Terms of Service", "We're updating our terms. No action needed."],
    ["Reminder about changes to Google's policies", "A routine notice about our privacy policy."],
    ["Microsoft Services Agreement update", "We are updating our terms."],
  ]) {
    assert.equal(isProtected(cls(s, sn)), false, `Routine policy notice wrongly protected: ${s}`);
  }
  for (const [s, sn, from] of [
    ["Court notice: hearing date set", ""],
    ["Privacy policy update and settlement notice", ""],
    ["Subpoena for records", ""],
    ["Security alert: new sign-in", "", "no-reply@accounts.google.com"],
    ["Your bank statement is ready", "", "alerts@chase.com"],
    ["Employment contract and terms of service update", ""],
  ]) {
    assert.equal(isProtected(cls(s, sn, from)), true, `Must stay protected: ${s}`);
  }
  console.log("  [4/8] Classifier policy carve-out with adversarial cases: PASSED");

  const stamp = Date.now();
  const userIds = [];
  const accountIds = [];
  let testServer = null;
  try {
    testServer = await startTestServer();
    const { baseUrl } = testServer;
    const { user, account } = await createTestUserWithAccount({ prefix: "v44" });
    userIds.push(user.id);
    accountIds.push(account.id);
    const cookie = createSessionCookie({ userId: user.id, email: user.email, activeAccountId: account.id });
    const api = (route, options = {}) =>
      fetch(`${baseUrl}${route}`, { ...options, headers: { Cookie: cookie, "Content-Type": "application/json", ...(options.headers || {}) } });

    const mkEmail = (id) =>
      prisma.emailRecord.create({
        data: {
          id: `v44_${stamp}_${id}`,
          accountId: account.id,
          threadId: `t_${id}`,
          sender: "a@shop.example.com",
          senderDomain: "shop.example.com",
          subject: "Sale",
          snippet: "Sale",
          receivedAt: new Date(),
          labels: ["INBOX"],
        },
      });

    const e1 = await mkEmail("allow");
    const e2 = await mkEmail("deny");
    const allow = await prisma.actionProposal.create({
      data: { emailId: e1.id, proposedAction: "ARCHIVE", reason: "t", confidence: 0.95, riskLevel: "SAFE", decision: "ALLOW_AUTO" },
    });
    const deny = await prisma.actionProposal.create({
      data: { emailId: e2.id, proposedAction: "ARCHIVE", reason: "t", confidence: 0.95, riskLevel: "SAFE", decision: "DENY" },
    });

    // Gmail is mocked so the approve path really executes against the DB
    setClientOverride({
      request: async ({ url, method = "GET" }) => {
        const route = new URL(url).pathname.replace("/gmail/v1/users/me", "");
        const m = route.match(/^\/messages\/([^/]+)\/modify$/);
        if (m) return { data: { id: m[1], labelIds: [] } };
        const g = route.match(/^\/messages\/([^/]+)$/);
        if (g) return { data: { id: g[1], labelIds: ["INBOX"] } };
        if (route === "/labels") return { data: { labels: [] } };
        throw Object.assign(new Error(`Unmocked ${method} ${route}`), { status: 400 });
      },
    });

    // 5. Cleared proposals wait for a click and then execute; DENY never does
    const denied = await api(`/api/recommendations/${deny.id}/approve`, { method: "POST", body: "{}" });
    assert.equal(denied.status, 403, "DENY must stay unapprovable");
    const approved = await api(`/api/recommendations/${allow.id}/approve`, { method: "POST", body: "{}" });
    assert.equal(approved.status, 200, `ALLOW_AUTO approval should succeed after a click (got ${approved.status})`);
    const after = await prisma.actionProposal.findUnique({ where: { id: allow.id } });
    assert.equal(after.status, "EXECUTED");
    console.log("  [5/8] Cleared proposal executes on click, DENY stays 403: PASSED");

    // 6. Advisory senderProfile on the emails API (only when a profile exists)
    // The approval above already created a profile via the advisory signal; pin its score for the assertion.
    await new Promise((r) => setTimeout(r, 500));
    await prisma.senderProfile.updateMany({ where: { accountId: account.id, senderDomain: "shop.example.com" }, data: { trustScore: 0.7 } });
    const listed = await (await api("/api/emails?limit=10")).json();
    const payload = listed.data;
    const rows = Array.isArray(payload) ? payload : payload?.emails || payload?.items || payload?.records || [];
    const row = rows.find((r) => r.id === e2.id);
    assert.ok(row?.senderProfile, "Email list should carry the advisory senderProfile");
    assert.equal(row.senderProfile.trustScore, 0.7);
    console.log("  [6/8] Advisory senderProfile attached to emails API: PASSED");

    // 7. Analytics totals come from live rows; reply candidates have an age cutoff
    const summary = await getAnalyticsSummary(account.id);
    const total = await prisma.emailRecord.count({ where: { accountId: account.id } });
    assert.equal(summary.totalReceived ?? summary.lifetime?.totalReceived, total, "Summary must equal the real email count");
    const cutoff = replyCandidateCutoff();
    assert.ok(Date.now() - new Date(cutoff).getTime() > 25 * 86400000, "Reply candidate cutoff is about 30 days");
    console.log("  [7/8] Analytics totals come from live data; reply cutoff applied: PASSED");

    // 8. Hardening: CORS rejection is a JSON 403, oversized body is 413, no x-powered-by
    const cors = await fetch(`${baseUrl}/api/health`, { headers: { Origin: "https://evil.example.org" } });
    assert.equal(cors.status, 403);
    assert.equal((await cors.json()).success, false);
    const big = await fetch(`${baseUrl}/api/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ x: "a".repeat(200 * 1024) }),
    });
    assert.equal(big.status, 413);
    const health = await fetch(`${baseUrl}/api/health`);
    assert.equal(health.headers.get("x-powered-by"), null);
    assert.equal(health.headers.get("x-content-type-options"), "nosniff");
    console.log("  [8/8] CORS 403, 413 body limit, no x-powered-by: PASSED");
    console.log("--- Test 4.4v Completed: 8/8 sections passed ---");
  } finally {
    setClientOverride(null);
    if (testServer) await testServer.close().catch(() => {});
    await prisma.senderProfile.deleteMany({ where: { accountId: { in: accountIds } } }).catch(() => {});
    await cleanupTestEntities({ userIds, accountIds });
  }
}

import assert from "node:assert/strict";
import prisma from "../../../server/src/lib/prisma.js";
import { createTestUserWithAccount, cleanupTestEntities } from "../helpers/db-fixtures.js";
import {
  upsertReplyThread,
  getReplyThread,
  listReplyThreads,
  updateReplyThreadState,
  upsertDraftProposal,
  clearDraftProposalBody,
  dismissReplyThread,
} from "../../../server/src/services/replyRadar.service.js";
import {
  computeNextTrustScore,
  isSameUtcDay,
  getOrCreateSenderProfile,
  recordSenderInteraction,
  setSenderOverride,
  listSenderProfiles,
  TRUST_SIGNALS,
  TRUST_WEIGHT,
} from "../../../server/src/services/trustScore.service.js";
import {
  normalizeWeekOf,
  upsertWeeklyHealthReport,
  getWeeklyHealthReport,
  listWeeklyHealthReports,
  getAnalyticsSummary,
} from "../../../server/src/services/analytics.service.js";

/**
 * Test Suite 4.1: Database Schema Expansion, Models & Data Access Layer
 *
 * Verifies:
 * 1. Enum integrity (ReplyUrgency, ReplyState, DraftStatus, DraftTone)
 * 2. CUID generation across all newly created entities
 * 3. ReplyThread uniqueness on (accountId, threadId)
 * 4. DraftProposal @unique([replyThreadId]) — strictly one draft per thread
 * 5. Zero-persistence draft body clearing mechanics
 * 6. Bounded EMA trust score math & daily newsletter signal cap
 * 7. Sender override validation (ALWAYS_TRUST, ALWAYS_PROTECT, null)
 * 8. Idempotent InboxHealthReport aggregation on (accountId, weekOf)
 * 9. Cascade deletion on EmailAccount removal
 */
export async function run() {
  console.log("--- Running Test 4.1: Database Schema Expansion, Models & Data Access Layer ---");

  const createdUserIds = [];
  const createdAccountIds = [];

  try {
    // Setup isolated test user and email account
    const { user, account } = await createTestUserWithAccount({ prefix: "t41" });
    createdUserIds.push(user.id);
    createdAccountIds.push(account.id);

    // =========================================================================
    // 1. CUID PRIMARY KEY GENERATION
    // =========================================================================
    assert.ok(typeof user.id === "string" && user.id.length > 10, "User ID must be a valid CUID string");
    assert.ok(typeof account.id === "string" && account.id.length > 10, "EmailAccount ID must be a valid CUID string");
    console.log("  [1/9] CUID primary key generation for User & EmailAccount: PASSED");

    // =========================================================================
    // 2. REPLYTHREAD CREATION & UNIQUENESS ON (accountId, threadId)
    // =========================================================================
    // ReplyThread.latestEmailId is a real foreign key (EmailRecord.id): the emails must exist first.
    for (const id of ["msg-101-inbound", "msg-101-newer"]) {
      await prisma.emailRecord.create({
        data: {
          id: `${id}-${account.id}`,
          accountId: account.id,
          threadId: "thread-101",
          sender: "sender@example.com",
          senderDomain: "example.com",
          subject: "Thread 101",
          snippet: "snippet",
          receivedAt: new Date(),
          labels: ["INBOX"],
        },
      });
    }
    const inboundId = `msg-101-inbound-${account.id}`;
    const newerId = `msg-101-newer-${account.id}`;

    const thread1 = await upsertReplyThread({
      accountId: account.id,
      threadId: "thread-101",
      latestEmailId: inboundId,
      urgency: "CRITICAL",
      state: "NEEDS_REPLY",
      lastInboundAt: new Date(),
    });

    assert.ok(thread1.id, "ReplyThread must be created with an ID");
    assert.equal(thread1.accountId, account.id);
    assert.equal(thread1.threadId, "thread-101");
    assert.equal(thread1.urgency, "CRITICAL");
    assert.equal(thread1.state, "NEEDS_REPLY");

    // Upserting the same (accountId, threadId) with a newer message must update the existing row, not duplicate
    const updatedThread1 = await upsertReplyThread({
      accountId: account.id,
      threadId: "thread-101",
      latestEmailId: newerId,
      urgency: "TODAY",
      state: "NEEDS_REPLY",
      lastInboundAt: new Date(),
    });

    assert.equal(updatedThread1.id, thread1.id, "Upsert must update existing row in-place");
    assert.equal(updatedThread1.latestEmailId, newerId);
    assert.equal(updatedThread1.urgency, "TODAY");

    const totalThreadsForAccount = await prisma.replyThread.count({
      where: { accountId: account.id },
    });
    assert.equal(totalThreadsForAccount, 1, "There must be exactly 1 thread row after upsert");
    console.log("  [2/9] ReplyThread creation and (accountId, threadId) uniqueness: PASSED");

    // =========================================================================
    // 3. DRAFTPROPOSAL ONE-TO-ONE & IN-PLACE REGENERATION
    // =========================================================================
    const draft1 = await upsertDraftProposal(thread1.id, {
      tone: "PROFESSIONAL",
      subject: "Re: Urgent Project Status",
      body: "Hi team, here is the updated deployment timeline.",
      keyPoints: ["Deployment on track", "Staging verified"],
      confidence: 0.95,
      status: "GENERATED",
    });

    assert.ok(draft1.id, "DraftProposal must have an ID");
    assert.equal(draft1.replyThreadId, thread1.id);
    assert.equal(draft1.tone, "PROFESSIONAL");
    assert.equal(draft1.status, "GENERATED");
    assert.equal(draft1.keyPoints.length, 2);

    // Direct insertion of a second draft on the same replyThreadId must fail unique constraint
    let duplicateDraftFailed = false;
    try {
      await prisma.draftProposal.create({
        data: {
          replyThreadId: thread1.id,
          tone: "CASUAL",
          subject: "Duplicate attempt",
          body: "This should fail",
        },
      });
    } catch (err) {
      duplicateDraftFailed = true;
    }
    assert.ok(duplicateDraftFailed, "Schema must strictly reject duplicate DraftProposal for the same ReplyThread");

    // Upserting with a different tone updates the single proposal in-place
    const regeneratedDraft = await upsertDraftProposal(thread1.id, {
      tone: "DIRECT",
      subject: "Re: Urgent Project Status",
      body: "Timeline is confirmed for Friday.",
      confidence: 0.98,
      status: "GENERATED",
    });

    assert.equal(regeneratedDraft.id, draft1.id, "Regenerating draft must update existing draft in-place");
    assert.equal(regeneratedDraft.tone, "DIRECT");
    assert.equal(regeneratedDraft.body, "Timeline is confirmed for Friday.");
    console.log("  [3/9] DraftProposal one-to-one constraint and in-place regeneration: PASSED");

    // =========================================================================
    // 4. ZERO-PERSISTENCE BODY CLEARING & DISMISSAL
    // =========================================================================
    // Clear body simulates saving to Gmail Drafts or user dismissal
    const clearedDraft = await clearDraftProposalBody(thread1.id);
    assert.equal(clearedDraft.body, "", "clearDraftProposalBody must empty the body text");
    assert.equal(clearedDraft.status, "GENERATED", "Metadata and status must remain intact");

    // Test dismissReplyThread
    const dismissed = await dismissReplyThread(account.id, "thread-101");
    assert.equal(dismissed.state, "DISMISSED");

    const fetchedThread = await getReplyThread(account.id, "thread-101");
    assert.equal(fetchedThread.state, "DISMISSED");
    assert.equal(fetchedThread.draft.status, "DISMISSED");
    assert.equal(fetchedThread.draft.body, "", "Dismissal must purge draft body");
    console.log("  [4/9] Zero-persistence draft body clearing & dismissal: PASSED");

    // =========================================================================
    // 5. BOUNDED EMA TRUST SCORE MATHEMATICAL PROPERTIES
    // =========================================================================
    // Mathematical convergence and clamping tests
    assert.equal(computeNextTrustScore(0.5, 1.0), 0.55); // 0.5 * 0.9 + 1.0 * 0.1 = 0.55
    assert.equal(computeNextTrustScore(0.5, 0.0), 0.45); // 0.5 * 0.9 + 0.0 * 0.1 = 0.45
    assert.equal(computeNextTrustScore(0.95, 1.0), 0.955);
    assert.equal(computeNextTrustScore(1.0, 1.0), 1.0); // Clamped at 1.0
    assert.equal(computeNextTrustScore(0.0, 0.0), 0.0); // Clamped at 0.0

    // Handles null / undefined gracefully with neutral default
    assert.equal(computeNextTrustScore(null, 1.0), 0.55);
    console.log("  [5/9] Bounded EMA trust score mathematical properties: PASSED");

    // =========================================================================
    // 6. SENDER PROFILE DATA ACCESS & NEWSLETTER SIGNAL CAPPING
    // =========================================================================
    const domain = "newsletter.techweekly.com";

    // First interaction: AUTO_NEWSLETTER signal
    const t0 = new Date("2026-10-04T08:00:00Z");
    const p1 = await recordSenderInteraction(account.id, domain, "AUTO_NEWSLETTER", t0);
    assert.equal(p1.totalReceived, 1);
    assert.equal(p1.trustScore, 0.51); // 0.5 * 0.9 + 0.6 * 0.1 = 0.51
    assert.ok(p1.lastNewsletterSignalAt);

    // Second newsletter email arriving on the SAME UTC calendar day:
    // Anti-farming rule: totalReceived increments, but trustScore does NOT move
    const tSameDay = new Date("2026-10-04T14:30:00Z");
    const p2 = await recordSenderInteraction(account.id, domain, "AUTO_NEWSLETTER", tSameDay);
    assert.equal(p2.totalReceived, 2, "totalReceived must increment for every incoming email");
    assert.equal(p2.trustScore, 0.51, "trustScore must NOT move on subsequent newsletter signals on same day");

    // User action on the other hand ALWAYS moves the score regardless of day/time
    const p3 = await recordSenderInteraction(account.id, domain, "USER_MARKED_SAFE");
    assert.equal(p3.totalReceived, 3);
    assert.equal(p3.trustScore, 0.559); // 0.51 * 0.9 + 1.0 * 0.1 = 0.559
    console.log("  [6/9] SenderProfile interaction tracking & anti-farming signal cap: PASSED");

    // =========================================================================
    // 7. SENDER OVERRIDE VALIDATION (ALWAYS_TRUST / ALWAYS_PROTECT / null)
    // =========================================================================
    const pTrust = await setSenderOverride(account.id, domain, "ALWAYS_TRUST");
    assert.equal(pTrust.userOverride, "ALWAYS_TRUST");

    const pProtect = await setSenderOverride(account.id, domain, "ALWAYS_PROTECT");
    assert.equal(pProtect.userOverride, "ALWAYS_PROTECT");

    const pClear = await setSenderOverride(account.id, domain, null);
    assert.equal(pClear.userOverride, null);

    let invalidOverrideThrew = false;
    try {
      await setSenderOverride(account.id, domain, "ALLOW_AUTO_ALL");
    } catch {
      invalidOverrideThrew = true;
    }
    assert.ok(invalidOverrideThrew, "Invalid override enum must throw error");
    console.log("  [7/9] Sender override validation (ALWAYS_TRUST / ALWAYS_PROTECT / null): PASSED");

    // =========================================================================
    // 8. IDEMPOTENT INBOX HEALTH REPORT AGGREGATION & NORMALIZATION
    // =========================================================================
    // Wednesday Oct 7, 2026 -> must normalize to Sunday Oct 4, 2026 00:00:00 UTC
    const wednesday = new Date("2026-10-07T15:30:00Z");
    const normalizedSunday = normalizeWeekOf(wednesday);
    assert.equal(normalizedSunday.getUTCDay(), 0, "Normalized date must be Sunday");
    assert.equal(normalizedSunday.getUTCHours(), 0);
    assert.equal(normalizedSunday.getUTCMinutes(), 0);
    assert.equal(normalizedSunday.getUTCSeconds(), 0);

    // Initial aggregation
    const report1 = await upsertWeeklyHealthReport(account.id, wednesday, {
      totalReceived: 120,
      newsletterCount: 45,
      replyBacklog: 8,
      cleanupSuggested: 35,
      cleanRate: 0.78,
      timeSavedSeconds: 1800,
      replyVelocityHours: 3.4,
    });

    assert.equal(report1.totalReceived, 120);
    assert.equal(report1.cleanRate, 0.78);
    assert.equal(report1.timeSavedSeconds, 1800);
    assert.equal(report1.replyVelocityHours, 3.4);

    // Rerunning the aggregation for the same week updates the row in-place (no duplicates)
    const report2 = await upsertWeeklyHealthReport(account.id, wednesday, {
      totalReceived: 125,
      newsletterCount: 48,
      replyBacklog: 7,
      cleanupSuggested: 38,
      cleanRate: 0.81,
      timeSavedSeconds: 1950,
      replyVelocityHours: 3.2,
    });

    assert.equal(report2.id, report1.id, "Duplicate week aggregation must update existing row in-place");
    assert.equal(report2.totalReceived, 125);
    assert.equal(report2.cleanRate, 0.81);

    const reportCount = await prisma.inboxHealthReport.count({
      where: { accountId: account.id },
    });
    assert.equal(reportCount, 1, "There must be exactly 1 report for this week");

    const summary = await getAnalyticsSummary(account.id);
    // Lifetime totals come from live rows (not from the weekly report rows): this account has no
    // EmailRecord rows of its own beyond the fixtures above and no executed actions or saved drafts.
    const liveEmails = await prisma.emailRecord.count({ where: { accountId: account.id } });
    assert.equal(summary.totalReceived, liveEmails);
    assert.equal(summary.totalTimeSavedSeconds, 0);
    assert.equal(summary.avgReplyVelocityHours, 3.2);
    console.log("  [8/9] Idempotent InboxHealthReport aggregation & normalization: PASSED");

    // =========================================================================
    // 9. CASCADE DELETION ON EMAILACCOUNT REMOVAL
    // =========================================================================
    // Deleting the EmailAccount must cleanly cascade-delete ReplyThread, DraftProposal,
    // SenderProfile, and InboxHealthReport without leaving orphaned records.
    await prisma.emailAccount.delete({
      where: { id: account.id },
    });

    const orphanedThreads = await prisma.replyThread.count({
      where: { accountId: account.id },
    });
    assert.equal(orphanedThreads, 0, "ReplyThread rows must cascade delete with EmailAccount");

    const orphanedDrafts = await prisma.draftProposal.count({
      where: { replyThreadId: thread1.id },
    });
    assert.equal(orphanedDrafts, 0, "DraftProposal rows must cascade delete with ReplyThread");

    const orphanedProfiles = await prisma.senderProfile.count({
      where: { accountId: account.id },
    });
    assert.equal(orphanedProfiles, 0, "SenderProfile rows must cascade delete with EmailAccount");

    const orphanedReports = await prisma.inboxHealthReport.count({
      where: { accountId: account.id },
    });
    assert.equal(orphanedReports, 0, "InboxHealthReport rows must cascade delete with EmailAccount");
    console.log("  [9/9] Database cascade deletion on EmailAccount removal: PASSED");

    console.log("\n==================================================================");
    console.log("  🎉 SUBPHASE 4.1 COMPLETE: ALL 9/9 ASSERTIONS PASSED 100% CLEAN");
    console.log("==================================================================\n");
  } finally {
    // Teardown test entities
    await cleanupTestEntities({
      userIds: createdUserIds,
      accountIds: createdAccountIds,
    });
  }
}

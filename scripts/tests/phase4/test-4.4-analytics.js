import assert from "node:assert/strict";
import prisma from "../../../server/src/lib/prisma.js";
import { createTestUserWithAccount, cleanupTestEntities } from "../helpers/db-fixtures.js";
import {
  calculateMedian,
  normalizeWeekOf,
  aggregateInboxHealthReport,
  aggregateAllAccountsWeeklyHealth,
  getAnalyticsSummary,
  listWeeklyHealthReports,
  getWeeklyHealthReport,
} from "../../../server/src/services/analytics.service.js";
import {
  scheduleWeeklyAnalyticsJob,
  clearExpiredDraftBodies,
} from "../../../server/src/services/maintenance.service.js";
import { processMaintenanceJob } from "../../../server/src/workers/maintenance.worker.js";
import { getMaintenanceQueue } from "../../../server/src/services/queue.service.js";
import { getWeeklyReports, getSummary } from "../../../server/src/controllers/analytics.controller.js";

/**
 * Test Suite 4.4: Inbox Health Analytics Engine & Weekly Report Aggregator
 *
 * Verifies:
 * 1. Statistical median calculation & numerical edge cases (calculateMedian)
 * 2. Date normalization to preceding Sunday 00:00:00.000 UTC
 * 3. Fixture mailbox setup with known counts (emails, newsletters, proposals, threads)
 * 4. Exact metric assertions for aggregateInboxHealthReport
 * 5. Idempotent re-run & duplicate suppression on (accountId, weekOf)
 * 6. Zero-Persistence Invariant 2: Purging draft bodies older than 14 days
 * 7. BullMQ weekly analytics job scheduler & real worker processing
 * 8. REST API endpoints (GET /api/analytics/weekly & GET /api/analytics/summary) with lazy backfill
 * 9. Strict multi-tenant isolation (cross-account query returns 404)
 */
export async function run() {
  console.log("--- Running Test 4.4: Inbox Health Analytics Engine & Weekly Report Aggregator ---");

  const createdUserIds = [];
  const createdAccountIds = [];
  const createdEmailIds = [];
  const createdThreadIds = [];

  try {
    // =========================================================================
    // 1. STATISTICAL MEDIAN CALCULATION (calculateMedian)
    // =========================================================================
    assert.equal(calculateMedian([]), null, "Empty array must return null");
    assert.equal(calculateMedian(null), null, "Null input must return null");
    assert.equal(calculateMedian(undefined), null, "Undefined input must return null");
    assert.equal(calculateMedian([42]), 42, "Single element must return itself");
    assert.equal(calculateMedian([9, 1, 5]), 5, "Odd length array must return middle element");
    assert.equal(calculateMedian([10, 20, 30, 40]), 25, "Even length array must return average of 2 middle elements");
    assert.equal(calculateMedian([1.5, 2.5]), 2.0, "Decimals must average correctly");
    assert.equal(calculateMedian([-10, 0, 10, 20, 30]), 10, "Negatives and zeros must calculate accurately");
    console.log("  [1/9] Statistical median calculation & numerical edge cases (calculateMedian): PASSED");

    // =========================================================================
    // 2. DATE NORMALIZATION TO SUNDAY 00:00:00.000 UTC
    // =========================================================================
    const sundayDate = new Date("2026-10-04T15:30:00Z");
    const normSunday = normalizeWeekOf(sundayDate);
    assert.equal(normSunday.toISOString(), "2026-10-04T00:00:00.000Z", "Sunday must remain Sunday 00:00 UTC");

    const wednesdayDate = new Date("2026-10-07T18:45:12Z");
    const normWednesday = normalizeWeekOf(wednesdayDate);
    assert.equal(normWednesday.toISOString(), "2026-10-04T00:00:00.000Z", "Wednesday must normalize to preceding Sunday");

    const saturdayDate = new Date("2026-10-10T23:59:59Z");
    const normSaturday = normalizeWeekOf(saturdayDate);
    assert.equal(normSaturday.toISOString(), "2026-10-04T00:00:00.000Z", "Saturday must normalize to preceding Sunday");

    assert.equal(normSaturday.getUTCDay(), 0);
    assert.equal(normSaturday.getUTCHours(), 0);
    assert.equal(normSaturday.getUTCMinutes(), 0);
    assert.equal(normSaturday.getUTCSeconds(), 0);
    assert.equal(normSaturday.getUTCMilliseconds(), 0);
    console.log("  [2/9] Date normalization to preceding Sunday 00:00:00.000 UTC: PASSED");

    // =========================================================================
    // 3. FIXTURE MAILBOX SETUP WITH KNOWN COUNTS
    // Window: Sunday Sep 20, 2026 00:00:00 UTC to Sunday Sep 27, 2026 00:00:00 UTC
    // =========================================================================
    const { user: userA, account: accountA } = await createTestUserWithAccount({
      email: `analytics_user_${Date.now()}@example.com`,
    });
    createdUserIds.push(userA.id);
    createdAccountIds.push(accountA.id);

    const testWeek = new Date("2026-09-20T00:00:00.000Z");
    const weekStart = normalizeWeekOf(testWeek);
    const weekEnd = new Date(weekStart.getTime() + 7 * 24 * 60 * 60 * 1000);

    // Create 6 emails for Account A in this window:
    // - 2 with category NEWSLETTER
    // - 1 with classification category NEWSLETTER
    // - 2 PERSONAL
    // - 1 TRANSACTIONAL
    const emailFixtureSpecs = [
      { id: `mail-44-1-${Date.now()}`, category: "NEWSLETTER", date: "2026-09-21T09:00:00Z" },
      { id: `mail-44-2-${Date.now()}`, category: "NEWSLETTER", date: "2026-09-21T14:00:00Z" },
      { id: `mail-44-3-${Date.now()}`, category: "UNCATEGORIZED", classifyAs: "NEWSLETTER", date: "2026-09-22T10:00:00Z" },
      { id: `mail-44-4-${Date.now()}`, category: "PERSONAL", date: "2026-09-23T11:00:00Z" },
      { id: `mail-44-5-${Date.now()}`, category: "PERSONAL", date: "2026-09-24T12:00:00Z" },
      { id: `mail-44-6-${Date.now()}`, category: "RECEIPT", date: "2026-09-25T15:00:00Z" },
    ];

    for (const spec of emailFixtureSpecs) {
      createdEmailIds.push(spec.id);
      await prisma.emailRecord.create({
        data: {
          id: spec.id,
          accountId: accountA.id,
          threadId: `th-${spec.id}`,
          sender: "sender@example.com",
          senderDomain: "example.com",
          subject: `Test Email ${spec.id}`,
          snippet: "Snippet text",
          receivedAt: new Date(spec.date),
          category: spec.category,
          classification: spec.classifyAs
            ? {
                create: {
                  category: spec.classifyAs,
                  priority: "MEDIUM",
                  riskLevel: "LOW",
                  confidence: 0.95,
                  modelVersion: "gemini-3.5-flash-lite",
                  reason: "Detected newsletter",
                },
              }
            : undefined,
        },
      });
    }

    // Proposals: 3 created in this week
    // - 1 ARCHIVE executed
    // - 1 LABEL executed
    // - 1 ARCHIVE proposed
    await prisma.actionProposal.create({
      data: {
        emailId: emailFixtureSpecs[0].id,
        proposedAction: "ARCHIVE",
        reason: "Newsletter noise cleanup",
        confidence: 0.95,
        riskLevel: "LOW",
        decision: "REQUIRE_APPROVAL",
        status: "EXECUTED",
        createdAt: new Date("2026-09-21T10:00:00Z"),
        executedAt: new Date("2026-09-21T10:30:00Z"),
      },
    });

    await prisma.actionProposal.create({
      data: {
        emailId: emailFixtureSpecs[1].id,
        proposedAction: "LABEL",
        reason: "Apply newsletter label",
        confidence: 0.92,
        riskLevel: "LOW",
        decision: "REQUIRE_APPROVAL",
        status: "EXECUTED",
        createdAt: new Date("2026-09-21T15:00:00Z"),
        executedAt: new Date("2026-09-21T16:00:00Z"),
      },
    });

    await prisma.actionProposal.create({
      data: {
        emailId: emailFixtureSpecs[2].id,
        proposedAction: "ARCHIVE",
        reason: "Archive recommendation",
        confidence: 0.88,
        riskLevel: "LOW",
        decision: "REQUIRE_APPROVAL",
        status: "PROPOSED",
        createdAt: new Date("2026-09-22T11:00:00Z"),
      },
    });

    // Reply Threads:
    // - Thread 1: NEEDS_REPLY (replyBacklog = 1)
    // - Thread 2: ANSWERED (lastInbound at 08:00, answered at 11:00 -> 3.0h)
    // - Thread 3: ANSWERED (lastInbound at 08:00, answered at 13:00 -> 5.0h)
    // Median velocity of [3.0, 5.0] = 4.0 hours!
    const th1 = await prisma.replyThread.create({
      data: {
        accountId: accountA.id,
        threadId: `th-active-1-${Date.now()}`,
        latestEmailId: emailFixtureSpecs[3].id,
        urgency: "TODAY",
        state: "NEEDS_REPLY",
        lastInboundAt: new Date("2026-09-23T11:00:00Z"),
      },
    });
    createdThreadIds.push(th1.id);

    const th2 = await prisma.replyThread.create({
      data: {
        accountId: accountA.id,
        threadId: `th-answered-2-${Date.now()}`,
        latestEmailId: emailFixtureSpecs[4].id,
        urgency: "CRITICAL",
        state: "ANSWERED",
        lastInboundAt: new Date("2026-09-24T08:00:00Z"),
        answeredAt: new Date("2026-09-24T11:00:00Z"), // +3.0 hours
      },
    });
    createdThreadIds.push(th2.id);

    const th3 = await prisma.replyThread.create({
      data: {
        accountId: accountA.id,
        threadId: `th-answered-3-${Date.now()}`,
        latestEmailId: emailFixtureSpecs[5].id,
        urgency: "THIS_WEEK",
        state: "ANSWERED",
        lastInboundAt: new Date("2026-09-25T08:00:00Z"),
        answeredAt: new Date("2026-09-25T13:00:00Z"), // +5.0 hours
      },
    });
    createdThreadIds.push(th3.id);

    // Draft proposal on Thread 2 saved to Gmail in this week window
    await prisma.draftProposal.create({
      data: {
        replyThreadId: th2.id,
        tone: "PROFESSIONAL",
        subject: "Re: Handled email",
        body: "Draft body text",
        keyPoints: ["Handled"],
        status: "SAVED_TO_GMAIL",
        updatedAt: new Date("2026-09-24T12:00:00Z"),
      },
    });

    console.log("  [3/9] Fixture mailbox setup with known counts: PASSED");

    // =========================================================================
    // 4. EXACT METRIC ASSERTIONS FOR aggregateInboxHealthReport
    // =========================================================================
    const report = await aggregateInboxHealthReport(accountA.id, testWeek);

    assert.equal(report.accountId, accountA.id);
    assert.equal(report.totalReceived, 6, "Total received must be 6");
    assert.equal(report.newsletterCount, 3, "Newsletters must be 3 (2 by category, 1 by classification)");
    assert.equal(report.replyBacklog, 1, "Reply backlog must be 1 (Thread 1 in NEEDS_REPLY)");
    assert.equal(report.cleanupSuggested, 3, "Cleanup suggested proposals must be 3");
    // Clean rate = distinct emails actually cleaned up (2 executed proposals on 2 emails) / 6 received
    assert.equal(report.cleanRate, 0.333, "Clean rate must be 2 / 6 = 0.333");

    // Time saved: (2 executed proposals * 15s) + (1 saved draft * 60s) = 30 + 60 = 90s
    assert.equal(report.timeSavedSeconds, 90, "Time saved seconds must equal 90s");

    // Reply velocity: median of [3.0, 5.0] = 4.0 hours
    assert.equal(report.replyVelocityHours, 4.0, "Reply velocity must be median 4.0h");
    console.log("  [4/9] Exact metric assertions for aggregateInboxHealthReport: PASSED");

    // =========================================================================
    // 5. IDEMPOTENT RE-RUN & DUPLICATE SUPPRESSION
    // =========================================================================
    const initialReportId = report.id;
    const rerunReport = await aggregateInboxHealthReport(accountA.id, testWeek);

    assert.equal(rerunReport.id, initialReportId, "Rerun must update existing record in place");
    assert.equal(rerunReport.totalReceived, 6);

    const reportCount = await prisma.inboxHealthReport.count({
      where: {
        accountId: accountA.id,
        weekOf: weekStart,
      },
    });
    assert.equal(reportCount, 1, "There must remain exactly 1 report row for this week");
    console.log("  [5/9] Idempotent re-run & duplicate suppression: PASSED");

    // =========================================================================
    // 6. ZERO-PERSISTENCE INVARIANT 2: PURGING DRAFT BODIES OLDER THAN 14 DAYS
    // =========================================================================
    // Draft A: 18 days old with body
    const expiredDraftThread = await prisma.replyThread.create({
      data: {
        accountId: accountA.id,
        threadId: `th-expired-${Date.now()}`,
        latestEmailId: emailFixtureSpecs[0].id,
        urgency: "FLEXIBLE",
        state: "NEEDS_REPLY",
        lastInboundAt: new Date(Date.now() - 20 * 24 * 60 * 60 * 1000),
      },
    });
    createdThreadIds.push(expiredDraftThread.id);

    const expiredDraft = await prisma.draftProposal.create({
      data: {
        replyThreadId: expiredDraftThread.id,
        tone: "PROFESSIONAL",
        subject: "Re: Old Thread",
        body: "Confidential body text that MUST be purged after 14 days",
        keyPoints: ["Secret 1"],
        status: "GENERATED",
        updatedAt: new Date(Date.now() - 18 * 24 * 60 * 60 * 1000),
      },
    });

    // Draft B: 3 days old with body (must NOT be purged)
    const recentDraftThread = await prisma.replyThread.create({
      data: {
        accountId: accountA.id,
        threadId: `th-recent-${Date.now()}`,
        latestEmailId: emailFixtureSpecs[1].id,
        urgency: "FLEXIBLE",
        state: "NEEDS_REPLY",
        lastInboundAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
      },
    });
    createdThreadIds.push(recentDraftThread.id);

    const recentDraft = await prisma.draftProposal.create({
      data: {
        replyThreadId: recentDraftThread.id,
        tone: "CASUAL",
        subject: "Re: Recent Thread",
        body: "Active draft body that must be retained",
        keyPoints: ["Active"],
        status: "GENERATED",
        updatedAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
      },
    });

    // Execute cleanup
    const purgeResult = await clearExpiredDraftBodies(14);
    assert.ok(purgeResult.clearedCount >= 1, "Must have cleared at least 1 expired draft body");

    const reloadedExpired = await prisma.draftProposal.findUnique({
      where: { id: expiredDraft.id },
    });
    assert.equal(reloadedExpired.body, "", "Expired draft body must be purged to empty string");
    assert.equal(reloadedExpired.subject, "Re: Old Thread", "Metadata must be preserved");
    assert.deepEqual(reloadedExpired.keyPoints, ["Secret 1"], "Keypoints must be preserved");

    const reloadedRecent = await prisma.draftProposal.findUnique({
      where: { id: recentDraft.id },
    });
    assert.equal(reloadedRecent.body, "Active draft body that must be retained", "Recent draft body must be preserved");
    console.log("  [6/9] Zero-Persistence Invariant 2: Purging draft bodies older than 14 days: PASSED");

    // =========================================================================
    // 7. BULLMQ JOB SCHEDULER & WORKER PROCESSING
    // =========================================================================
    const scheduler = await scheduleWeeklyAnalyticsJob();
    assert.ok(scheduler, "Weekly job scheduler must register successfully");

    // Verify idempotent scheduler registration
    const schedulerAgain = await scheduleWeeklyAnalyticsJob();
    assert.ok(schedulerAgain, "Scheduling again must return existing scheduler without crashing");

    // Simulate worker processing an analytics job
    const mockBullJob = {
      id: "test-maintenance-analytics-job",
      name: "weekly-health-analytics",
      // Scoped to this suite's own account: the database is shared, so an unscoped run would write
      // reports for every other connected account.
      data: { type: "AGGREGATE_ALL_ACCOUNTS", weekOf: testWeek, accountIds: [accountA.id] },
      updateProgress: async () => {},
    };

    const workerResult = await processMaintenanceJob(mockBullJob);
    assert.equal(workerResult.total, 1, "Worker must process exactly the scoped account");
    assert.equal(workerResult.aggregatedCount, 1, "The scoped account must aggregate successfully");
    console.log("  [7/9] BullMQ weekly analytics job scheduler & real worker processing: PASSED");

    // =========================================================================
    // 8. REST API ENDPOINTS (GET /api/analytics/weekly & GET /api/analytics/summary)
    // =========================================================================
    let weeklyResponse = null;
    const mockWeeklyRes = {
      status: (code) => {
        assert.equal(code, 200);
        return {
          json: (data) => {
            weeklyResponse = data;
          },
        };
      },
    };

    await getWeeklyReports(
      {
        user: { id: userA.id },
        query: { accountId: accountA.id, weeks: "12" },
      },
      mockWeeklyRes
    );

    assert.ok(weeklyResponse.success, "Weekly response must be success");
    assert.ok(Array.isArray(weeklyResponse.data.reports), "Reports must be an array");
    assert.ok(weeklyResponse.data.reports.length >= 1, "Must contain aggregated reports");

    let summaryResponse = null;
    const mockSummaryRes = {
      status: (code) => {
        assert.equal(code, 200);
        return {
          json: (data) => {
            summaryResponse = data;
          },
        };
      },
    };

    await getSummary(
      {
        user: { id: userA.id },
        query: { accountId: accountA.id },
      },
      mockSummaryRes
    );

    assert.ok(summaryResponse.success, "Summary response must be success");
    // Lifetime figures are computed from live rows, so they must equal the real counts.
    const liveTotal = await prisma.emailRecord.count({ where: { accountId: accountA.id } });
    const liveNewsletters = await prisma.emailRecord.count({ where: { accountId: accountA.id, category: "NEWSLETTER" } });
    assert.equal(summaryResponse.data.summary.totalReceived, liveTotal);
    assert.ok(liveTotal >= 6);
    assert.equal(summaryResponse.data.summary.totalNewsletters, liveNewsletters);
    assert.ok(summaryResponse.data.summary.totalTimeSavedSeconds >= 90);
    console.log("  [8/9] REST API endpoints (GET /api/analytics/weekly & summary): PASSED");

    // =========================================================================
    // 9. STRICT MULTI-TENANT ISOLATION
    // =========================================================================
    const { user: userB, account: accountB } = await createTestUserWithAccount({
      email: `analytics_user_b_${Date.now()}@example.com`,
    });
    createdUserIds.push(userB.id);
    createdAccountIds.push(accountB.id);

    // User B tries to query User A's account
    let isolationResponse = null;
    let isolationStatusCode = null;
    const mockIsolationRes = {
      status: (code) => {
        isolationStatusCode = code;
        return {
          json: (data) => {
            isolationResponse = data;
          },
        };
      },
    };

    await getWeeklyReports(
      {
        user: { id: userB.id }, // Logged in as User B
        query: { accountId: accountA.id }, // Requesting User A's account!
      },
      mockIsolationRes
    );

    assert.equal(isolationStatusCode, 404, "Cross-tenant access must return HTTP 404");
    assert.equal(isolationResponse.success, false, "Cross-tenant access response must be failure");
    console.log("  [9/9] Strict multi-tenant isolation: PASSED");

    console.log("\n==================================================================");
    console.log("  🎉 SUBPHASE 4.4 COMPLETE: ALL 9/9 ASSERTIONS PASSED 100% CLEAN");
    console.log("==================================================================\n");
  } finally {
    // Teardown created entities cleanly
    if (createdThreadIds.length > 0) {
      await prisma.draftProposal.deleteMany({
        where: { replyThreadId: { in: createdThreadIds } },
      }).catch(() => {});
      await prisma.replyThread.deleteMany({
        where: { id: { in: createdThreadIds } },
      }).catch(() => {});
    }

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

    if (createdAccountIds.length > 0) {
      await prisma.inboxHealthReport.deleteMany({
        where: { accountId: { in: createdAccountIds } },
      }).catch(() => {});
    }

    await cleanupTestEntities({ userIds: createdUserIds, accountIds: createdAccountIds });
  }
}

import prisma from "../lib/prisma.js";
import logger from "../utils/logger.js";
import { replyCandidateCutoff } from "./replyRadar.service.js";

/**
 * Analytics Service - Data Access Layer (Phase 4.1 / 4.4)
 *
 * Computes and stores weekly inbox health metrics with idempotent (accountId, weekOf)
 * constraints, Sunday 00:00 UTC normalization, and lifetime metric aggregation.
 */

/**
 * Calculates the median of an array of numeric values.
 * Returns null if the array is empty or invalid.
 *
 * @param {number[]} numbers
 * @returns {number | null}
 */
export function calculateMedian(numbers) {
  if (!Array.isArray(numbers) || numbers.length === 0) return null;
  const validNumbers = numbers.filter((n) => typeof n === "number" && !Number.isNaN(n));
  if (validNumbers.length === 0) return null;

  const sorted = [...validNumbers].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);

  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Normalizes a given date to the preceding Sunday at 00:00:00.000 UTC.
 *
 * @param {Date | string | number} inputDate
 * @returns {Date} Normalized Sunday 00:00 UTC Date
 */
export function normalizeWeekOf(inputDate) {
  const date = new Date(inputDate);
  const day = date.getUTCDay(); // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
  const normalized = new Date(date);
  normalized.setUTCDate(date.getUTCDate() - day);
  normalized.setUTCHours(0, 0, 0, 0);
  return normalized;
}

/**
 * Start (Sunday 00:00 UTC) of the most recent COMPLETED week. The Sunday-midnight cron fires at the
 * very start of a new week, so "this week" is empty at that moment; the report it must produce is
 * the week that just ended.
 *
 * @param {Date | string | number} [now=new Date()]
 * @returns {Date}
 */
export function previousCompletedWeekStart(now = new Date()) {
  return new Date(normalizeWeekOf(now).getTime() - 7 * 24 * 60 * 60 * 1000);
}

/**
 * Upserts a weekly InboxHealthReport row idempotently on (accountId, weekOf).
 *
 * @param {string} accountId
 * @param {Date | string} weekOf
 * @param {Object} metrics
 * @param {number} [metrics.totalReceived=0]
 * @param {number} [metrics.newsletterCount=0]
 * @param {number} [metrics.replyBacklog=0]
 * @param {number} [metrics.cleanupSuggested=0]
 * @param {number} [metrics.cleanRate=0]
 * @param {number} [metrics.timeSavedSeconds=0]
 * @param {number | null} [metrics.replyVelocityHours=null]
 * @returns {Promise<import("@prisma/client").InboxHealthReport>}
 */
export async function upsertWeeklyHealthReport(accountId, weekOf, metrics = {}) {
  const normalizedWeek = normalizeWeekOf(weekOf);
  const {
    totalReceived = 0,
    newsletterCount = 0,
    replyBacklog = 0,
    cleanupSuggested = 0,
    cleanRate = 0,
    timeSavedSeconds = 0,
    replyVelocityHours = null,
  } = metrics;

  return await prisma.inboxHealthReport.upsert({
    where: {
      accountId_weekOf: {
        accountId,
        weekOf: normalizedWeek,
      },
    },
    create: {
      accountId,
      weekOf: normalizedWeek,
      totalReceived,
      newsletterCount,
      replyBacklog,
      cleanupSuggested,
      cleanRate,
      timeSavedSeconds,
      replyVelocityHours,
    },
    update: {
      totalReceived,
      newsletterCount,
      replyBacklog,
      cleanupSuggested,
      cleanRate,
      timeSavedSeconds,
      replyVelocityHours,
    },
  });
}

/**
 * Computes and aggregates weekly inbox health metrics from real database rows
 * for a specific account and calendar week window [weekStart, weekEnd).
 *
 * Metrics computed:
 * - totalReceived: Number of emails received in [weekStart, weekEnd)
 * - newsletterCount: Number of emails classified as NEWSLETTER in [weekStart, weekEnd)
 * - replyBacklog: Threads in NEEDS_REPLY state AS OF AGGREGATION TIME (not reconstructed historically)
 * - cleanupSuggested: Action proposals generated during the week
 * - cleanRate: Distinct emails cleaned up this week / emails received this week [0.0, 1.0]
 * - timeSavedSeconds: (executed proposals * 15s) + (saved drafts * 60s)
 * - replyVelocityHours: Median duration in hours from last inbound to answeredAt
 *
 * @param {string} accountId
 * @param {Date | string} weekOf
 * @returns {Promise<import("@prisma/client").InboxHealthReport>}
 */
export async function aggregateInboxHealthReport(accountId, weekOf) {
  const weekStart = normalizeWeekOf(weekOf);
  const weekEnd = new Date(weekStart.getTime() + 7 * 24 * 60 * 60 * 1000);

  // 1. Total emails received in this week window
  const totalReceived = await prisma.emailRecord.count({
    where: {
      accountId,
      receivedAt: {
        gte: weekStart,
        lt: weekEnd,
      },
    },
  });

  // 2. Newsletters received in this week window
  const newsletterCount = await prisma.emailRecord.count({
    where: {
      accountId,
      receivedAt: {
        gte: weekStart,
        lt: weekEnd,
      },
      OR: [
        { category: "NEWSLETTER" },
        { classification: { category: "NEWSLETTER" } },
      ],
    },
  });

  // 3. Reply backlog: threads requiring human reply
  const replyBacklog = await prisma.replyThread.count({
    where: {
      accountId,
      state: "NEEDS_REPLY",
      lastInboundAt: { lt: weekEnd },
    },
  });

  // 4. Cleanup suggested: proposals generated in this week
  const cleanupSuggested = await prisma.actionProposal.count({
    where: {
      email: { accountId },
      createdAt: {
        gte: weekStart,
        lt: weekEnd,
      },
    },
  });

  // 5. Proposals EXECUTED during this week (executedAt is set atomically with the transition).
  const executedThisWeek = await prisma.actionProposal.findMany({
    where: {
      email: { accountId },
      status: "EXECUTED",
      executedAt: {
        gte: weekStart,
        lt: weekEnd,
      },
    },
    select: { emailId: true },
  });
  const executedProposals = executedThisWeek.length;
  const distinctCleanedEmails = new Set(executedThisWeek.map((p) => p.emailId)).size;

  // Clean rate: distinct emails the user actually cleaned up this week / emails received this week,
  // clamped to [0.0, 1.0] (also enforced by a database CHECK constraint).
  const cleanRate = totalReceived > 0
    ? Math.min(1.0, Math.round((distinctCleanedEmails / totalReceived) * 1000) / 1000)
    : 0;

  // 6. Time saved: (executed proposals * 15s) + (saved drafts * 60s)

  const savedDrafts = await prisma.draftProposal.count({
    where: {
      replyThread: { accountId },
      status: "SAVED_TO_GMAIL",
      updatedAt: {
        gte: weekStart,
        lt: weekEnd,
      },
    },
  });

  const timeSavedSeconds = (executedProposals * 15) + (savedDrafts * 60);

  // 7. Reply velocity: median hours from inbound to answeredAt for threads answered this week
  const answeredThreads = await prisma.replyThread.findMany({
    where: {
      accountId,
      state: "ANSWERED",
      answeredAt: {
        gte: weekStart,
        lt: weekEnd,
      },
    },
    select: {
      lastInboundAt: true,
      answeredAt: true,
    },
  });

  const durationsHours = answeredThreads
    .map((t) => (new Date(t.answeredAt).getTime() - new Date(t.lastInboundAt).getTime()) / (1000 * 60 * 60))
    .filter((h) => !Number.isNaN(h) && h >= 0);

  const medianHours = calculateMedian(durationsHours);
  const replyVelocityHours = medianHours !== null ? Math.round(medianHours * 10) / 10 : null;

  // Persist idempotently on (accountId, weekOf)
  return await upsertWeeklyHealthReport(accountId, weekStart, {
    totalReceived,
    newsletterCount,
    replyBacklog,
    cleanupSuggested,
    cleanRate,
    timeSavedSeconds,
    replyVelocityHours,
  });
}

/**
 * Aggregates weekly health reports for all connected email accounts.
 *
 * @param {Date | string} [weekOf] - Week to aggregate; defaults to the most recent COMPLETED week
 * @param {Object} [options]
 * @param {string[]} [options.accountIds] - Restrict to these accounts (tests / targeted backfills) so a
 *   run never writes reports for unrelated accounts in a shared database
 * @returns {Promise<{ aggregatedCount: number, total: number, results: Array<any> }>}
 */
export async function aggregateAllAccountsWeeklyHealth(weekOf = previousCompletedWeekStart(), { accountIds = null } = {}) {
  const accounts = await prisma.emailAccount.findMany({
    where: {
      status: "CONNECTED",
      ...(Array.isArray(accountIds) ? { id: { in: accountIds } } : {}),
    },
    select: { id: true },
  });

  const results = [];
  for (const account of accounts) {
    try {
      const report = await aggregateInboxHealthReport(account.id, weekOf);
      results.push({ accountId: account.id, success: true, reportId: report.id });
    } catch (err) {
      logger.error(`Failed to aggregate health report for account ${account.id}:`, err);
      results.push({ accountId: account.id, success: false, error: err.message });
    }
  }

  return {
    aggregatedCount: results.filter((r) => r.success).length,
    total: accounts.length,
    results,
  };
}

/**
 * Retrieves a single weekly report by accountId and weekOf.
 *
 * @param {string} accountId
 * @param {Date | string} weekOf
 * @returns {Promise<import("@prisma/client").InboxHealthReport | null>}
 */
export async function getWeeklyHealthReport(accountId, weekOf) {
  const normalizedWeek = normalizeWeekOf(weekOf);
  return await prisma.inboxHealthReport.findUnique({
    where: {
      accountId_weekOf: {
        accountId,
        weekOf: normalizedWeek,
      },
    },
  });
}

/**
 * Lists weekly health reports for an account ordered by weekOf descending.
 *
 * @param {string} accountId
 * @param {Object} [options]
 * @param {number} [options.weeks=12] - Number of weeks to retrieve (capped at 52)
 * @returns {Promise<import("@prisma/client").InboxHealthReport[]>}
 */
export async function listWeeklyHealthReports(accountId, { weeks = 12 } = {}) {
  const cappedLimit = Math.min(Math.max(1, weeks), 52);
  return await prisma.inboxHealthReport.findMany({
    where: {
      accountId,
    },
    orderBy: {
      weekOf: "desc",
    },
    take: cappedLimit,
  });
}

/**
 * Computes lifetime / summary analytics for an account.
 *
 * Lifetime figures come from the live data, not from the weekly report rows: reports only exist for the
 * weeks that were aggregated (the dashboard backfills at most 8), so summing them under-reports a
 * mailbox that holds far more mail. Weekly rows still drive the velocity average and the series.
 *
 * @param {string} accountId
 * @returns {Promise<Object>}
 */
export async function getAnalyticsSummary(accountId) {
  const [reports, totalReceived, totalNewsletters, executed, savedDrafts, backlog] = await Promise.all([
    prisma.inboxHealthReport.findMany({
      where: { accountId },
      orderBy: { weekOf: "desc" },
    }),
    prisma.emailRecord.count({ where: { accountId } }),
    prisma.emailRecord.count({ where: { accountId, category: "NEWSLETTER" } }),
    prisma.actionProposal.findMany({
      where: { email: { accountId }, status: "EXECUTED" },
      select: { emailId: true },
    }),
    prisma.draftProposal.count({ where: { replyThread: { accountId }, status: "SAVED_TO_GMAIL" } }),
    prisma.replyThread.count({ where: { accountId, state: "NEEDS_REPLY", lastInboundAt: { gte: replyCandidateCutoff() } } }),
  ]);

  const executedProposals = executed.length;
  const distinctCleanedEmails = new Set(executed.map((p) => p.emailId)).size;
  const totalTimeSavedSeconds = executedProposals * 15 + savedDrafts * 60;

  const reportsWithVelocity = reports.filter((r) => typeof r.replyVelocityHours === "number");
  const avgReplyVelocityHours = reportsWithVelocity.length > 0
    ? Math.round((reportsWithVelocity.reduce((acc, r) => acc + r.replyVelocityHours, 0) / reportsWithVelocity.length) * 10) / 10
    : null;

  return {
    totalReceived,
    totalNewsletters,
    totalTimeSavedSeconds,
    avgReplyVelocityHours,
    cleanRate: totalReceived > 0 ? Math.min(1, Math.round((distinctCleanedEmails / totalReceived) * 1000) / 1000) : 0,
    currentReplyBacklog: backlog,
    weeksTracked: reports.length,
  };
}

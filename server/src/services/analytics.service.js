import prisma from "../lib/prisma.js";
import logger from "../utils/logger.js";

/**
 * Analytics Service - Data Access Layer (Phase 4.1 / 4.4)
 *
 * Computes and stores weekly inbox health metrics with idempotent (accountId, weekOf)
 * constraints, Sunday 00:00 UTC normalization, and lifetime metric aggregation.
 */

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
 * @param {string} accountId
 * @returns {Promise<Object>}
 */
export async function getAnalyticsSummary(accountId) {
  const reports = await prisma.inboxHealthReport.findMany({
    where: { accountId },
    orderBy: { weekOf: "desc" },
  });

  const totalReceived = reports.reduce((acc, r) => acc + r.totalReceived, 0);
  const totalNewsletters = reports.reduce((acc, r) => acc + r.newsletterCount, 0);
  const totalTimeSavedSeconds = reports.reduce((acc, r) => acc + r.timeSavedSeconds, 0);

  const reportsWithVelocity = reports.filter((r) => typeof r.replyVelocityHours === "number");
  const avgReplyVelocityHours = reportsWithVelocity.length > 0
    ? Math.round((reportsWithVelocity.reduce((acc, r) => acc + r.replyVelocityHours, 0) / reportsWithVelocity.length) * 10) / 10
    : null;

  const latestReport = reports[0] || null;

  return {
    totalReceived,
    totalNewsletters,
    totalTimeSavedSeconds,
    avgReplyVelocityHours,
    cleanRate: latestReport ? latestReport.cleanRate : 0,
    currentReplyBacklog: latestReport ? latestReport.replyBacklog : 0,
    weeksTracked: reports.length,
  };
}

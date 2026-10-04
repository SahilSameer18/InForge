import prisma from "../lib/prisma.js";
import {
  listWeeklyHealthReports,
  getAnalyticsSummary,
  aggregateInboxHealthReport,
  previousCompletedWeekStart,
} from "../services/analytics.service.js";
import { sendSuccess, sendError } from "../utils/response.js";
import logger from "../utils/logger.js";

/** How many completed weeks the dashboard lazily backfills when the cron could not run. */
const BACKFILL_WEEKS = 8;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Resolves and validates an email account for the authenticated user.
 * Guarantees strict multi-tenant isolation: querying an account belonging
 * to another user returns null (triggering HTTP 404).
 *
 * Without an explicit accountId the user's CONNECTED account is preferred (enum order:
 * CONNECTED, DISCONNECTED, ERROR), with id as a stable tiebreaker. EmailAccount has no createdAt column.
 *
 * @param {string} userId
 * @param {string} [requestedAccountId]
 * @returns {Promise<import("@prisma/client").EmailAccount | null>}
 */
async function resolveUserAccount(userId, requestedAccountId) {
  if (requestedAccountId) {
    return await prisma.emailAccount.findFirst({
      where: {
        id: String(requestedAccountId),
        userId,
      },
    });
  }

  return await prisma.emailAccount.findFirst({
    where: { userId },
    orderBy: [{ status: "asc" }, { id: "asc" }],
  });
}

/**
 * Ensures recent completed weeks have a health report.
 * Free-tier instances sleep and can miss scheduled Sunday crons; this fallback aggregates missing
 * weeks (bounded, oldest relevant week first) when the dashboard loads. Weeks that ended before the
 * mailbox's first email are skipped. Never throws: analytics must not break the dashboard.
 *
 * @param {string} accountId
 */
async function ensureRecentWeeksAggregated(accountId) {
  try {
    const lastCompletedWeek = previousCompletedWeekStart();
    const weekStarts = Array.from(
      { length: BACKFILL_WEEKS },
      (_, i) => new Date(lastCompletedWeek.getTime() - i * WEEK_MS)
    );

    const [existing, oldestEmail] = await Promise.all([
      prisma.inboxHealthReport.findMany({
        where: { accountId, weekOf: { in: weekStarts } },
        select: { weekOf: true },
      }),
      prisma.emailRecord.findFirst({
        where: { accountId },
        orderBy: { receivedAt: "asc" },
        select: { receivedAt: true },
      }),
    ]);

    if (!oldestEmail) return; // Nothing to report yet

    const have = new Set(existing.map((r) => r.weekOf.getTime()));
    const missing = weekStarts
      .filter((weekStart) => !have.has(weekStart.getTime()))
      .filter((weekStart) => weekStart.getTime() + WEEK_MS > oldestEmail.receivedAt.getTime())
      .reverse(); // oldest first

    for (const weekStart of missing) {
      await aggregateInboxHealthReport(accountId, weekStart);
    }
  } catch (err) {
    logger.warn(`Failed to auto-aggregate recent weeks for account ${accountId}: ${err.message}`);
  }
}

/**
 * GET /api/analytics/weekly
 * Returns timeseries of weekly inbox health reports for the authenticated account.
 */
export async function getWeeklyReports(req, res, next) {
  try {
    const userId = req.user?.id;
    const requestedAccountId = req.query.accountId;
    const weeksParam = parseInt(req.query.weeks, 10);
    const weeks = Number.isNaN(weeksParam) ? 12 : Math.min(Math.max(1, weeksParam), 52);

    const account = await resolveUserAccount(userId, requestedAccountId);
    if (!account) {
      if (requestedAccountId) {
        return sendError(res, {
          statusCode: 404,
          message: "Email account not found or access denied.",
          errors: [{ field: "accountId", message: "Account does not exist for this user." }],
        });
      }
      return sendSuccess(res, {
        statusCode: 200,
        message: "No email accounts connected.",
        data: { reports: [] },
      });
    }

    await ensureRecentWeeksAggregated(account.id);

    const reports = await listWeeklyHealthReports(account.id, { weeks });

    return sendSuccess(res, {
      statusCode: 200,
      message: "Weekly health reports retrieved successfully.",
      data: { reports },
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/analytics/summary
 * Returns lifetime aggregate metrics (total received, clean rate, estimated time saved).
 */
export async function getSummary(req, res, next) {
  try {
    const userId = req.user?.id;
    const requestedAccountId = req.query.accountId;

    const account = await resolveUserAccount(userId, requestedAccountId);
    if (!account) {
      if (requestedAccountId) {
        return sendError(res, {
          statusCode: 404,
          message: "Email account not found or access denied.",
          errors: [{ field: "accountId", message: "Account does not exist for this user." }],
        });
      }
      return sendSuccess(res, {
        statusCode: 200,
        message: "No email accounts connected.",
        data: {
          summary: {
            totalReceived: 0,
            totalNewsletters: 0,
            totalTimeSavedSeconds: 0,
            avgReplyVelocityHours: null,
            cleanRate: 0,
            currentReplyBacklog: 0,
            weeksTracked: 0,
          },
        },
      });
    }

    await ensureRecentWeeksAggregated(account.id);

    const summary = await getAnalyticsSummary(account.id);

    return sendSuccess(res, {
      statusCode: 200,
      message: "Analytics summary retrieved successfully.",
      data: { summary },
    });
  } catch (error) {
    return next(error);
  }
}

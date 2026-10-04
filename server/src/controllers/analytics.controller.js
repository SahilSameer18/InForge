import prisma from "../lib/prisma.js";
import {
  listWeeklyHealthReports,
  getAnalyticsSummary,
  getWeeklyHealthReport,
  aggregateInboxHealthReport,
  normalizeWeekOf,
} from "../services/analytics.service.js";
import { sendSuccess, sendError } from "../utils/response.js";
import logger from "../utils/logger.js";

/**
 * Resolves and validates an email account for the authenticated user.
 * Guarantees strict multi-tenant isolation: querying an account belonging
 * to another user returns null (triggering HTTP 404).
 *
 * @param {string} userId
 * @param {string} [requestedAccountId]
 * @returns {Promise<import("@prisma/client").EmailAccount | null>}
 */
async function resolveUserAccount(userId, requestedAccountId) {
  if (requestedAccountId) {
    return await prisma.emailAccount.findFirst({
      where: {
        id: requestedAccountId,
        userId,
      },
    });
  }

  return await prisma.emailAccount.findFirst({
    where: { userId },
    orderBy: { createdAt: "asc" },
  });
}

/**
 * Ensures the previous calendar week's health report exists.
 * Free-tier instances sleep and can miss scheduled Sunday crons;
 * this fallback aggregates missing historical data on dashboard load.
 *
 * @param {string} accountId
 */
async function ensurePreviousWeekAggregated(accountId) {
  try {
    const now = new Date();
    const currentWeekSunday = normalizeWeekOf(now);
    const prevWeekSunday = new Date(currentWeekSunday.getTime() - 7 * 24 * 60 * 60 * 1000);

    const existing = await getWeeklyHealthReport(accountId, prevWeekSunday);
    if (!existing) {
      await aggregateInboxHealthReport(accountId, prevWeekSunday);
    }
  } catch (err) {
    logger.warn(`Failed to auto-aggregate previous week health report: ${err.message}`);
  }
}

/**
 * GET /api/analytics/weekly
 * Returns timeseries of weekly inbox health reports for the authenticated account.
 */
export async function getWeeklyReports(req, res) {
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

    // Lazy backfill: guarantee previous week is aggregated if missed
    await ensurePreviousWeekAggregated(account.id);

    const reports = await listWeeklyHealthReports(account.id, { weeks });

    return sendSuccess(res, {
      statusCode: 200,
      message: "Weekly health reports retrieved successfully.",
      data: { reports },
    });
  } catch (error) {
    logger.error("Error in getWeeklyReports:", error);
    return sendError(res, {
      statusCode: 500,
      message: "Failed to retrieve weekly health reports.",
      errors: [{ message: error.message }],
    });
  }
}

/**
 * GET /api/analytics/summary
 * Returns lifetime aggregate metrics (total received, clean rate, estimated time saved).
 */
export async function getSummary(req, res) {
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

    // Lazy backfill previous week if missing
    await ensurePreviousWeekAggregated(account.id);

    const summary = await getAnalyticsSummary(account.id);

    return sendSuccess(res, {
      statusCode: 200,
      message: "Analytics summary retrieved successfully.",
      data: { summary },
    });
  } catch (error) {
    logger.error("Error in getSummary:", error);
    return sendError(res, {
      statusCode: 500,
      message: "Failed to retrieve analytics summary.",
      errors: [{ message: error.message }],
    });
  }
}

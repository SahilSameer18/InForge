import prisma from "../lib/prisma.js";
import { enqueueSyncJob, syncMailbox } from "../services/sync.service.js";
import { getRedisClient } from "../config/redis.js";
import { sendSuccess, sendError } from "../utils/response.js";

/**
 * Triggers a manual mailbox synchronization run for the authenticated user's active account.
 * Enqueues an asynchronous background job and immediately returns HTTP 202 Accepted.
 * Endpoint: POST /api/sync/manual
 */
export async function triggerManualSync(req, res, next) {
  try {
    const accountId = req.body?.accountId || req.query?.accountId || req.account?.id;

    if (!accountId) {
      return sendError(res, {
        statusCode: 400,
        message: "No active email account specified for synchronization.",
        errors: [{ message: "accountId could not be resolved from session context or request body" }],
      });
    }

    // Verify account ownership
    const account = await prisma.emailAccount.findFirst({
      where: {
        id: accountId,
        userId: req.user.id,
      },
    });

    if (!account) {
      return sendError(res, {
        statusCode: 404,
        message: "Email account not found or does not belong to the current user.",
        errors: [{ message: `Account ${accountId} unauthorized for user ${req.user.id}` }],
      });
    }

    if (account.status === "DISCONNECTED") {
      return sendError(res, {
        statusCode: 403,
        message: "Cannot sync a disconnected account. Please reconnect via Google OAuth.",
        errors: [{ message: "Account status is DISCONNECTED" }],
      });
    }

    const result = await enqueueSyncJob({
      accountId,
      userId: req.user.id,
      syncType: "MANUAL",
    });

    if (result.status === "ENQUEUED") {
      return sendSuccess(res, {
        statusCode: 202,
        message: "Mailbox synchronization enqueued successfully",
        data: {
          accountId,
          jobId: result.jobId,
          status: "ENQUEUED",
        },
      });
    }

    if (result.skipped) {
      return sendSuccess(res, {
        statusCode: 200,
        message: result.reason || "Sync skipped — already in progress",
        data: {
          accountId,
          status: "SYNCING",
          skipped: true,
        },
      });
    }

    return sendSuccess(res, {
      statusCode: 200,
      message: result.isInitial
        ? `Initial mailbox backfill completed (${result.syncedCount} emails ingested)`
        : `Incremental delta sync completed (${result.syncedCount} new emails ingested)`,
      data: {
        accountId,
        ...result,
      },
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * Polls the current synchronization state, history cursor, and active lock for an email account.
 * Endpoint: GET /api/sync/:accountId/status
 */
export async function getSyncStatus(req, res, next) {
  try {
    const { accountId } = req.params;

    if (!accountId) {
      return sendError(res, {
        statusCode: 400,
        message: "accountId parameter is required.",
        errors: [{ field: "accountId", message: "Missing path parameter" }],
      });
    }

    // Verify account ownership
    const account = await prisma.emailAccount.findFirst({
      where: {
        id: accountId,
        userId: req.user.id,
      },
      include: {
        syncState: true,
      },
    });

    if (!account) {
      return sendError(res, {
        statusCode: 404,
        message: "Email account not found.",
        errors: [{ message: `Account ${accountId} does not exist for this user` }],
      });
    }

    const syncState = account.syncState;

    // Check live Redis distributed lock state if available
    const redisClient = getRedisClient();
    let isLockActive = false;
    if (redisClient && redisClient.status === "ready") {
      try {
        const lockVal = await redisClient.get(`lock:sync:account:${account.id}`);
        isLockActive = !!lockVal;
      } catch {
        // Fall back cleanly if Redis probe fails
      }
    }

    const effectiveSyncStatus = isLockActive ? "SYNCING" : (syncState?.lastStatus || "IDLE");

    return sendSuccess(res, {
      statusCode: 200,
      message: "Sync status retrieved successfully",
      data: {
        accountId: account.id,
        accountStatus: account.status,
        syncStatus: effectiveSyncStatus,
        isLockActive,
        lastHistoryId: syncState?.lastHistoryId || account.historyId || null,
        lastRunAt: syncState?.lastRunAt || null,
        lastSyncedAt: account.lastSyncedAt || null,
      },
    });
  } catch (error) {
    return next(error);
  }
}



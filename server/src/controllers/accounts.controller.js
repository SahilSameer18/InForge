import prisma from "../lib/prisma.js";
import { sendSuccess, sendError } from "../utils/response.js";

/**
 * GET /api/accounts
 * Retrieves all email accounts connected to the authenticated user.
 * Tokens are strictly excluded to preserve the cryptographic vault invariant.
 */
export async function listAccounts(req, res, next) {
  try {
    const userId = req.user.id;

    const accounts = await prisma.emailAccount.findMany({
      where: { userId },
      select: {
        id: true,
        userId: true,
        historyId: true,
        lastSyncedAt: true,
        status: true,
        syncState: {
          select: {
            lastStatus: true,
            lastRunAt: true,
          },
        },
        _count: {
          select: { emails: true },
        },
      },
      orderBy: { lastSyncedAt: "desc" },
    });

    return sendSuccess(res, {
      message: "Connected accounts retrieved successfully",
      data: {
        accounts: accounts.map((acc) => ({
          id: acc.id,
          userId: acc.userId,
          historyId: acc.historyId,
          lastSyncedAt: acc.lastSyncedAt,
          status: acc.status,
          syncStatus: acc.syncState?.lastStatus || "IDLE",
          lastRunAt: acc.syncState?.lastRunAt || null,
          totalEmails: acc._count?.emails || 0,
        })),
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/accounts/:id
 * Retrieves metadata for a specific account belonging to the authenticated user.
 */
export async function getAccountById(req, res, next) {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    const account = await prisma.emailAccount.findFirst({
      where: { id, userId },
      select: {
        id: true,
        userId: true,
        historyId: true,
        lastSyncedAt: true,
        status: true,
        syncState: {
          select: {
            lastStatus: true,
            lastRunAt: true,
          },
        },
        _count: {
          select: { emails: true },
        },
      },
    });

    if (!account) {
      return sendError(res, {
        statusCode: 404,
        message: "Email account not found or access denied",
        errors: [{ message: `No account exists with ID ${id} for this user` }],
      });
    }

    return sendSuccess(res, {
      message: "Account details retrieved successfully",
      data: {
        account: {
          id: account.id,
          userId: account.userId,
          historyId: account.historyId,
          lastSyncedAt: account.lastSyncedAt,
          status: account.status,
          syncStatus: account.syncState?.lastStatus || "IDLE",
          lastRunAt: account.syncState?.lastRunAt || null,
          totalEmails: account._count?.emails || 0,
        },
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * DELETE /api/accounts/:id
 * Disconnects an email account: the vaulted tokens and all related records
 * (EmailRecord/SyncState/SenderProfile/InboxHealthReport) are discarded via
 * cascading delete on the account row (see schema.prisma). No background
 * workers exist yet in Phase 1 (sync is manual-only), so deleting the row
 * is sufficient to halt future syncs — there is no in-flight job to cancel.
 */
export async function deleteAccount(req, res, next) {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    const account = await prisma.emailAccount.findFirst({
      where: { id, userId },
      select: { id: true },
    });

    if (!account) {
      return sendError(res, {
        statusCode: 404,
        message: "Email account not found or access denied",
        errors: [{ message: `No account exists with ID ${id} for this user` }],
      });
    }

    await prisma.emailAccount.delete({ where: { id } });

    return sendSuccess(res, {
      message: "Account disconnected successfully",
      data: { id },
    });
  } catch (error) {
    next(error);
  }
}



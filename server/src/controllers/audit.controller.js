import prisma from "../lib/prisma.js";
import { rollbackAction } from "../services/actions.service.js";
import { sendSuccess, sendError } from "../utils/response.js";

/**
 * InForge Audit Controller
 *
 * Exposes endpoints to inspect the immutable action audit trail and trigger 1-click rollbacks.
 */

/**
 * Lists audit logs for the authenticated user.
 * Endpoint: GET /api/audit
 */
export async function listAuditLogs(req, res, next) {
  try {
    const { limit = 20, cursor, reverted } = req.query;

    const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);

    const where = {
      userId: req.user.id,
    };

    if (reverted !== undefined) {
      where.reverted = reverted === "true" || reverted === true;
    }

    const queryOptions = {
      where,
      take: parsedLimit + 1,
      orderBy: { executedAt: "desc" },
    };

    if (cursor) {
      queryOptions.cursor = { id: cursor };
      queryOptions.skip = 1;
    }

    const items = await prisma.auditLog.findMany(queryOptions);

    let nextCursor = null;
    if (items.length > parsedLimit) {
      const nextItem = items.pop();
      nextCursor = nextItem.id;
    }

    return sendSuccess(res, {
      message: "Audit logs retrieved successfully.",
      data: {
        auditLogs: items,
        nextCursor,
        limit: parsedLimit,
      },
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * Executes a 1-click rollback of a previously executed action.
 * Endpoint: POST /api/audit/:id/undo
 */
export async function undoAuditAction(req, res, next) {
  try {
    const { id } = req.params;

    const result = await rollbackAction({
      auditLogId: id,
      userId: req.user.id,
    });

    return sendSuccess(res, {
      message: "Action successfully reverted. Prior labels restored.",
      data: {
        auditLog: result.auditLog,
        restoredEmailIds: result.restoredEmailIds,
      },
    });
  } catch (error) {
    const msg = error.message || "";

    if (msg.includes("not found") || msg.includes("does not belong")) {
      return sendError(res, {
        statusCode: 404,
        message: "Audit log entry not found or unauthorized.",
      });
    }

    if (msg.includes("already been reverted")) {
      return sendError(res, {
        statusCode: 409,
        message: "This action has already been reverted.",
      });
    }

    return next(error);
  }
}

export default {
  listAuditLogs,
  undoAuditAction,
};

import prisma from "../lib/prisma.js";

/**
 * InForge Audit Logger
 *
 * Every executed Gmail mutation writes an immutable before-state snapshot here
 * before anything changes, so a 1-click rollback can restore it exactly.
 */

/**
 * Records an audit log entry for an executed action.
 *
 * @param {Object} params
 * @param {string} params.userId
 * @param {"ARCHIVE"|"LABEL"|"MARK_READ"|"TRASH"|"RESTORE"|"UNSUBSCRIBE"} params.actionType
 * @param {string[]} params.targetEmailIds
 * @param {{ labels: string[], isRead: boolean }} params.previousState
 * @returns {Promise<Object>} Created AuditLog record
 */
export async function createAuditLogEntry({ userId, actionType, targetEmailIds, previousState }) {
  if (!userId || !actionType || !Array.isArray(targetEmailIds) || targetEmailIds.length === 0) {
    throw new Error("createAuditLogEntry: userId, actionType, and a non-empty targetEmailIds array are required.");
  }

  return prisma.auditLog.create({
    data: {
      userId,
      actionType,
      targetEmailIds,
      previousState,
    },
  });
}

/**
 * Retrieves a single audit log entry by ID.
 *
 * @param {string} auditLogId
 * @returns {Promise<Object|null>}
 */
export async function getAuditLogById(auditLogId) {
  return prisma.auditLog.findUnique({ where: { id: auditLogId } });
}

/**
 * Marks an audit log entry as reverted after a successful rollback.
 *
 * @param {string} auditLogId
 * @returns {Promise<Object>}
 */
export async function markAuditLogReverted(auditLogId) {
  return prisma.auditLog.update({
    where: { id: auditLogId },
    data: { reverted: true },
  });
}

export default {
  createAuditLogEntry,
  getAuditLogById,
  markAuditLogReverted,
};

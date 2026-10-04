import { createHash } from "node:crypto";
import prisma from "../lib/prisma.js";
import { getAuthenticatedClient, modifyMessageLabels, getOrCreateLabel } from "./gmail.service.js";
import { getAuditLogById } from "./audit.service.js";
import { getActionsQueue } from "./queue.service.js";
import { JITTER_BACKOFF } from "../config/queue.config.js";

/**
 * InForge Action Execution Service
 *
 * The ONLY module allowed to send Gmail mutation requests. Never called directly
 * from AI output — only from an already-evaluated ActionProposal whose Safety
 * Engine decision was ALLOW_AUTO, or that a human explicitly approved.
 * TRASH is never executed in V1, even defensively, regardless of caller input.
 */

const ALLOWLISTED_ACTIONS = Object.freeze(["LABEL", "ARCHIVE", "MARK_READ"]);

const CATEGORY_LABEL_MAP = Object.freeze({
  NEWSLETTER: "InForge/Newsletter",
  RECEIPT: "InForge/Receipt",
  PROTECTED: "InForge/Protected",
  PERSONAL: "InForge/Personal",
  UNCATEGORIZED: "InForge/Uncategorized",
});

/**
 * Builds the Gmail addLabelIds/removeLabelIds mutation for a given action.
 *
 * @param {string} actionType
 * @param {import("google-auth-library").OAuth2Client} client
 * @param {string} accountId
 * @param {string} category - EmailRecord.category, used to resolve the LABEL action's target label
 * @returns {Promise<{ addLabelIds: string[], removeLabelIds: string[] }>}
 */
async function buildLabelMutation(actionType, client, accountId, category) {
  if (actionType === "ARCHIVE") {
    return { addLabelIds: [], removeLabelIds: ["INBOX"] };
  }
  if (actionType === "MARK_READ") {
    return { addLabelIds: [], removeLabelIds: ["UNREAD"] };
  }
  if (actionType === "LABEL") {
    const labelName = CATEGORY_LABEL_MAP[category] || CATEGORY_LABEL_MAP.UNCATEGORIZED;
    const labelId = await getOrCreateLabel(client, labelName, accountId);
    return { addLabelIds: [labelId], removeLabelIds: [] };
  }
  throw new Error(`buildLabelMutation: unsupported actionType "${actionType}".`);
}

/**
 * Executes an allowlisted Gmail label mutation for a single already-evaluated proposal.
 * Snapshots the pre-mutation label/read state into AuditLog before touching Gmail.
 *
 * @param {Object} params
 * @param {string} params.accountId
 * @param {string} params.emailId
 * @param {"ARCHIVE"|"LABEL"|"MARK_READ"} params.actionType
 * @param {string} params.proposalId
 * @returns {Promise<{ auditLog: Object, emailRecord: Object, proposal: Object }>}
 */
export async function executeAction({ accountId, emailId, actionType, proposalId }) {
  const action = String(actionType || "").toUpperCase().trim();

  // Defense in depth: TRASH (and anything unrecognized) is never executed,
  // even if it somehow reaches this function.
  if (!ALLOWLISTED_ACTIONS.includes(action)) {
    throw new Error(`executeAction: actionType "${actionType}" is not allowlisted for automated execution.`);
  }

  const proposal = await prisma.actionProposal.findUnique({ where: { id: proposalId } });
  if (!proposal) {
    throw new Error(`executeAction: ActionProposal ${proposalId} not found.`);
  }
  if (proposal.emailId !== emailId) {
    throw new Error(`executeAction: ActionProposal ${proposalId} does not belong to email ${emailId}.`);
  }
  if (proposal.proposedAction !== action) {
    throw new Error(
      `executeAction: ActionProposal ${proposalId} was evaluated for "${proposal.proposedAction}", not "${action}".`
    );
  }

  // Hard Invariant (Rule 1 & Rule 2): Safety Engine DENY decision can NEVER be executed,
  // even if human status was tampered or corrupted to APPROVED.
  if (proposal.decision === "DENY") {
    throw new Error(
      `executeAction: ActionProposal ${proposalId} was vetoed by Safety Engine with decision DENY and cannot be executed.`
    );
  }

  // Only execute a proposal the Safety Engine cleared for auto-execution, or one a human approved.
  const isPreApproved = proposal.status === "PROPOSED" && proposal.decision === "ALLOW_AUTO";
  const isHumanApproved = proposal.status === "APPROVED";
  if (!isPreApproved && !isHumanApproved) {
    throw new Error(
      `executeAction: ActionProposal ${proposalId} is not eligible for execution (status=${proposal.status}, decision=${proposal.decision}).`
    );
  }

  const emailRecord = await prisma.emailRecord.findFirst({
    where: { id: emailId, accountId },
    include: { account: { select: { userId: true } } },
  });
  if (!emailRecord) {
    throw new Error(`executeAction: EmailRecord ${emailId} not found for account ${accountId}.`);
  }

  const previousState = {
    labels: emailRecord.labels,
    isRead: !emailRecord.labels.includes("UNREAD"),
  };

  const client = await getAuthenticatedClient(accountId);
  const mutation = await buildLabelMutation(action, client, accountId, emailRecord.category);
  const gmailResult = await modifyMessageLabels(client, emailId, mutation, accountId);

  const { emailRecord: updatedEmailRecord, proposal: updatedProposal, auditLog } = await prisma.$transaction(
    async (tx) => {
      // Compare-and-swap the proposal into EXECUTED from the exact status we validated above.
      // If a concurrent worker (e.g. a stalled-job redelivery) already finished it, this claims
      // nothing and the whole transaction aborts — so exactly one AuditLog is ever written.
      const claimed = await tx.actionProposal.updateMany({
        where: { id: proposalId, status: proposal.status, decision: { not: "DENY" } },
        data: { status: "EXECUTED", executedAt: new Date() },
      });
      if (claimed.count === 0) {
        const raceError = new Error(
          `executeAction: ActionProposal ${proposalId} was already executed by a concurrent worker.`
        );
        raceError.code = "ALREADY_EXECUTED";
        raceError.isPermanent = true;
        throw raceError;
      }

      const updatedEmailRecord = await tx.emailRecord.update({
        where: { id: emailId },
        data: { labels: gmailResult.labelIds },
      });

      const updatedProposal = await tx.actionProposal.findUnique({ where: { id: proposalId } });

      const auditLog = await tx.auditLog.create({
        data: {
          userId: emailRecord.account.userId,
          actionType: action,
          targetEmailIds: [emailId],
          previousState,
        },
      });

      return { emailRecord: updatedEmailRecord, proposal: updatedProposal, auditLog };
    }
  );

  return { auditLog, emailRecord: updatedEmailRecord, proposal: updatedProposal };
}

/**
 * Reverses a previously executed action using its stored previousState snapshot.
 * Idempotent: refuses to re-revert an already-reverted entry.
 *
 * @param {Object} params
 * @param {string} params.auditLogId
 * @param {string} [params.userId] - When provided, enforces ownership of the audit log
 * @returns {Promise<{ auditLog: Object, restoredEmailIds: string[] }>}
 */
export async function rollbackAction({ auditLogId, userId }) {
  const auditLog = await getAuditLogById(auditLogId);
  if (!auditLog) {
    throw new Error(`rollbackAction: AuditLog ${auditLogId} not found.`);
  }
  if (userId && auditLog.userId !== userId) {
    throw new Error(`rollbackAction: AuditLog ${auditLogId} does not belong to user ${userId}.`);
  }
  if (auditLog.reverted) {
    throw new Error(`rollbackAction: AuditLog ${auditLogId} has already been reverted.`);
  }

  const desiredLabels = auditLog.previousState?.labels;
  if (!Array.isArray(desiredLabels)) {
    throw new Error(`rollbackAction: AuditLog ${auditLogId} has no restorable label snapshot.`);
  }

  // Atomic Compare-And-Swap (CAS): Claim the rollback before dispatching external Gmail mutations.
  // Guarantees that concurrent double-undo requests cannot both execute.
  const claim = await prisma.auditLog.updateMany({
    where: {
      id: auditLogId,
      reverted: false,
      ...(userId ? { userId } : {}),
    },
    data: {
      reverted: true,
    },
  });

  if (claim.count === 0) {
    throw new Error(`rollbackAction: AuditLog ${auditLogId} has already been reverted.`);
  }

  try {
    for (const emailId of auditLog.targetEmailIds) {
      const emailRecord = await prisma.emailRecord.findUnique({ where: { id: emailId } });
      if (!emailRecord) continue; // Email may have been deleted since; skip rather than fail the whole rollback.

      const currentLabels = emailRecord.labels;
      const addLabelIds = desiredLabels.filter((l) => !currentLabels.includes(l));
      const removeLabelIds = currentLabels.filter((l) => !desiredLabels.includes(l));

      if (addLabelIds.length > 0 || removeLabelIds.length > 0) {
        const client = await getAuthenticatedClient(emailRecord.accountId);
        await modifyMessageLabels(client, emailId, { addLabelIds, removeLabelIds }, emailRecord.accountId);
      }

      await prisma.emailRecord.update({
        where: { id: emailId },
        data: { labels: desiredLabels },
      });
    }
  } catch (error) {
    // If Gmail mutations fail due to transient network issues, release the rollback claim so the action can be retried
    await prisma.auditLog.update({
      where: { id: auditLogId },
      data: { reverted: false },
    });
    throw error;
  }

  const updatedAuditLog = await getAuditLogById(auditLogId);
  return { auditLog: updatedAuditLog, restoredEmailIds: auditLog.targetEmailIds };
}

/**
 * Generates deterministic SHA-256 cryptographic idempotency key for action execution.
 *
 * @param {string} proposalId
 * @param {string} actionType
 * @param {string} userId
 * @returns {string} Hex-encoded SHA-256 digest
 */
export function generateIdempotencyKey(proposalId, actionType, userId) {
  return createHash("sha256")
    .update(`${proposalId}:${actionType}:${userId}`)
    .digest("hex");
}

/**
 * Enqueues an approved proposal action into the BullMQ actions queue.
 * Returns immediately with job metadata and cryptographic idempotency key.
 *
 * @param {Object} params
 * @param {string} params.proposalId
 * @param {string} params.actionType
 * @param {string} params.userId
 * @param {string} [params.accountId]
 * @param {string} [params.emailId]
 * @param {Object} [params.options]
 * @returns {Promise<{ status: string, jobId?: string, proposalId: string, idempotencyKey: string, isFallback?: boolean }>}
 */
export async function enqueueActionJob({
  proposalId,
  actionType,
  userId,
  accountId,
  emailId,
  options = {},
}) {
  if (!proposalId) {
    throw new Error("enqueueActionJob: proposalId is required.");
  }

  const idempotencyKey = generateIdempotencyKey(proposalId, actionType || "", userId || "");
  const actionsQueue = getActionsQueue();

  if (!actionsQueue) {
    console.warn("⚠️ [ActionsService] actionsQueue unavailable. Falling back to synchronous execution.");
    const result = await executeAction({
      accountId,
      emailId,
      actionType,
      proposalId,
    });
    return {
      status: "COMPLETED",
      isFallback: true,
      proposalId,
      idempotencyKey,
      ...result,
    };
  }

  const job = await actionsQueue.add(
    "executeAction",
    {
      proposalId,
      actionType,
      userId,
      accountId,
      emailId,
      idempotencyKey,
    },
    {
      attempts: 3,
      backoff: { ...JITTER_BACKOFF },
      jobId: `action:${proposalId}:${idempotencyKey.slice(0, 16)}`,
      ...options,
    }
  );

  return {
    status: "ENQUEUED",
    jobId: String(job.id),
    proposalId,
    idempotencyKey,
  };
}

export default {
  executeAction,
  rollbackAction,
  generateIdempotencyKey,
  enqueueActionJob,
};

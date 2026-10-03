import { createHash } from "node:crypto";
import prisma from "../lib/prisma.js";
import { QUEUE_NAMES } from "../config/queue.config.js";
import { createWorker } from "./index.js";
import { executeAction } from "../services/actions.service.js";
import { getRedisClient } from "../config/redis.js";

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
 * Processes an asynchronous Gmail action mutation job from the BullMQ actions queue.
 * Governed by cryptographic idempotency, Safety Engine hard invariants, and
 * atomic AuditLog snapshotting for 1-click Undo reversibility.
 *
 * @param {import("bullmq").Job} job
 * @returns {Promise<{ success: boolean, skipped?: boolean, reason?: string, auditLog?: Object }>}
 */
export async function processActionJob(job) {
  const {
    proposalId,
    actionType,
    userId,
    accountId: injectedAccountId,
    emailId: injectedEmailId,
    idempotencyKey: providedKey,
  } = job.data || {};

  if (!proposalId) {
    throw new Error("processActionJob: proposalId is required.");
  }

  // 1. Resolve or compute cryptographic idempotency key
  const idempotencyKey =
    providedKey || generateIdempotencyKey(proposalId, actionType || "", userId || "");

  const redis = getRedisClient();

  // 2. Cryptographic Idempotency Check in Redis
  // Claim execution for 5 minutes (300 seconds) using atomic SET NX EX
  if (redis) {
    const claim = await redis.set(
      `idempotency:${idempotencyKey}`,
      "PROCESSING",
      "NX",
      "EX",
      300
    );

    if (!claim) {
      console.log(`[ActionsWorker] Duplicate action job suppressed by idempotency key: ${idempotencyKey}`);
      return {
        success: true,
        skipped: true,
        reason: "DUPLICATE",
        idempotencyKey,
      };
    }
  }

  try {
    await job.updateProgress?.(15);

    // 3. Retrieve proposal from PostgreSQL
    const proposal = await prisma.actionProposal.findUnique({
      where: { id: proposalId },
      include: {
        email: {
          select: { id: true, accountId: true },
        },
      },
    });

    if (!proposal) {
      console.warn(`[ActionsWorker] ActionProposal ${proposalId} not found. Discarding unrecoverable job.`);
      if (redis) {
        await redis.del(`idempotency:${idempotencyKey}`).catch(() => {});
      }
      return {
        success: false,
        discarded: true,
        reason: `ActionProposal ${proposalId} not found in database.`,
      };
    }

    // 4. Hard Invariant Check (Rules 1 & 2): Safety Engine DENY can NEVER be executed
    if (proposal.decision === "DENY") {
      if (redis) {
        await redis.set(`idempotency:${idempotencyKey}`, "VETOED", "EX", 86400).catch(() => {});
      }
      throw new Error(
        `[ActionsWorker] Invariant Violation: ActionProposal ${proposalId} was vetoed by Safety Engine with decision DENY and cannot be executed.`
      );
    }

    // 5. Check if already executed
    if (proposal.status === "EXECUTED") {
      console.log(`[ActionsWorker] Proposal ${proposalId} has already been executed. Skipping.`);
      if (redis) {
        await redis.set(`idempotency:${idempotencyKey}`, "COMPLETED", "EX", 86400).catch(() => {});
      }
      return {
        success: true,
        skipped: true,
        reason: "ALREADY_EXECUTED",
        idempotencyKey,
      };
    }

    await job.updateProgress?.(40);

    const resolvedAccountId = injectedAccountId || proposal.email.accountId;
    const resolvedEmailId = injectedEmailId || proposal.email.id;
    const resolvedAction = actionType || proposal.proposedAction;

    console.log(`[ActionsWorker] Executing ${resolvedAction} for proposal ${proposalId} (Account: ${resolvedAccountId})...`);

    // 6. Execute allowlisted mutation via Gmail API with pre-state snapshot
    const result = await executeAction({
      accountId: resolvedAccountId,
      emailId: resolvedEmailId,
      actionType: resolvedAction,
      proposalId,
    });

    await job.updateProgress?.(100);

    // 7. Mark idempotency key as COMPLETED with 24-hour retention
    if (redis) {
      await redis.set(`idempotency:${idempotencyKey}`, "COMPLETED", "EX", 86400).catch(() => {});
    }

    return {
      success: true,
      idempotencyKey,
      ...result,
    };
  } catch (error) {
    console.error(`[ActionsWorker] Error processing proposal ${proposalId}:`, error.message || error);

    // On transient execution failure, release lock so BullMQ retry can re-attempt
    if (redis && !error.message?.includes("Invariant Violation")) {
      await redis.del(`idempotency:${idempotencyKey}`).catch(() => {});
    }

    throw error;
  }
}

/**
 * Instantiates and starts the BullMQ actions queue worker.
 *
 * @param {Object} [options={}] - Custom BullMQ worker options
 * @returns {Promise<import("bullmq").Worker>}
 */
export async function startActionsWorker(options = {}) {
  const worker = await createWorker(
    QUEUE_NAMES.ACTIONS,
    (job) => processActionJob(job),
    {
      concurrency: 5,
      ...options,
    }
  );

  console.log(`⚡ [ActionsWorker] Worker started for queue '${QUEUE_NAMES.ACTIONS}' (Concurrency: 5).`);
  return worker;
}

export default {
  generateIdempotencyKey,
  processActionJob,
  startActionsWorker,
};

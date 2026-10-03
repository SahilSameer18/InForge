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
  // Claim execution for 5 minutes using atomic SET NX EX. The claim value carries the owning
  // job id: if the SAME job is redelivered (stalled-job recovery after a worker crash) it must be
  // allowed to resume, otherwise its own leftover claim would make it skip the work forever and
  // the approved action would never execute. A claim owned by any other job is a true duplicate.
  const claimKey = `idempotency:${idempotencyKey}`;
  const claimOwner = `PROCESSING:${job.id ?? "inline"}`;

  if (redis) {
    const claim = await redis.set(claimKey, claimOwner, "NX", "EX", 300);

    if (!claim) {
      const current = await redis.get(claimKey);
      if (current !== claimOwner) {
        console.log(`[ActionsWorker] Duplicate action job suppressed by idempotency key: ${idempotencyKey}`);
        return {
          success: true,
          skipped: true,
          reason: "DUPLICATE",
          idempotencyKey,
        };
      }
      console.warn(`[ActionsWorker] Resuming redelivered job ${job.id} that still owns its idempotency claim.`);
      await redis.expire(claimKey, 300);
    }
  }

  try {
    await job.updateProgress?.(15);

    // 3. Retrieve proposal from PostgreSQL
    const proposal = await prisma.actionProposal.findUnique({
      where: { id: proposalId },
      include: {
        email: {
          select: { id: true, accountId: true, account: { select: { userId: true } } },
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

    // 3b. Tenant integrity: job payload must agree with the database. Never trust queued
    // identifiers over the proposal's real owner — a mismatched payload is rejected permanently.
    const ownerMismatch =
      (userId && proposal.email.account.userId !== userId) ||
      (injectedAccountId && injectedAccountId !== proposal.email.accountId) ||
      (injectedEmailId && injectedEmailId !== proposal.email.id);
    if (ownerMismatch) {
      const mismatchError = new Error(
        `[ActionsWorker] ActionProposal ${proposalId} does not belong to the user/account/email named in the job payload.`
      );
      mismatchError.isPermanent = true;
      throw mismatchError;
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

    const resolvedAccountId = proposal.email.accountId;
    const resolvedEmailId = proposal.email.id;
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
    // A concurrent worker finished this proposal between our eligibility check and our commit.
    // The DB compare-and-swap guarantees exactly one execution, so this is a safe no-op.
    if (error.code === "ALREADY_EXECUTED") {
      console.log(`[ActionsWorker] Proposal ${proposalId} was completed concurrently. Skipping.`);
      if (redis) {
        await redis.set(claimKey, "COMPLETED", "EX", 86400).catch(() => {});
      }
      return { success: true, skipped: true, reason: "ALREADY_EXECUTED", idempotencyKey };
    }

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

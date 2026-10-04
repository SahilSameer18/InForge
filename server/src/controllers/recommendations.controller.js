import prisma from "../lib/prisma.js";
import { executeAction, enqueueActionJob } from "../services/actions.service.js";
import { sendSuccess, sendError } from "../utils/response.js";
import { recordSenderInteraction } from "../services/trustScore.service.js";

/**
 * Records an advisory trust signal without ever affecting the caller (fire-and-forget).
 *
 * @param {string} accountId
 * @param {string|null|undefined} senderDomain
 * @param {"USER_APPROVED"|"USER_REJECTED"} signal
 */
function recordUserSignal(accountId, senderDomain, signal) {
  if (!accountId || !senderDomain) return;
  recordSenderInteraction(accountId, senderDomain, signal).catch((err) =>
    console.warn(`[Recommendations] Sender memory update skipped (${signal}): ${err.message}`)
  );
}

/**
 * InForge Recommendations Controller
 *
 * Manages retrieval, atomic approval, and rejection of AI-proposed actions.
 * Enforces strict Rule 1/Rule 2 invariants:
 * - Proposals with decision === 'DENY' can NEVER be approved (returns HTTP 403).
 * - Concurrent approvals on the same proposal are protected via atomic DB update (returns HTTP 409).
 */

/**
 * Lists recommendations / action proposals for the authenticated user.
 * Endpoint: GET /api/recommendations
 */
export async function listRecommendations(req, res, next) {
  try {
    const { status = "PROPOSED", decision, limit = 20, cursor } = req.query;

    const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);

    const where = {
      email: {
        account: {
          userId: req.user.id,
        },
      },
    };

    if (status && status !== "ALL") {
      where.status = status;
    }

    if (decision && decision !== "ALL") {
      where.decision = decision;
    }

    const queryOptions = {
      where,
      take: parsedLimit + 1,
      orderBy: { createdAt: "desc" },
      include: {
        email: {
          select: {
            id: true,
            accountId: true,
            subject: true,
            sender: true,
            senderDomain: true,
            snippet: true,
            category: true,
            isProtected: true,
            protectedCategory: true,
            receivedAt: true,
            labels: true,
            classification: { select: { modelVersion: true, requiresReply: true } },
          },
        },
      },
    };

    if (cursor) {
      queryOptions.cursor = { id: cursor };
      queryOptions.skip = 1;
    }

    const items = await prisma.actionProposal.findMany(queryOptions);

    let nextCursor = null;
    if (items.length > parsedLimit) {
      const nextItem = items.pop();
      nextCursor = nextItem.id;
    }

    return sendSuccess(res, {
      message: "Recommendations retrieved successfully.",
      data: {
        recommendations: items,
        nextCursor,
        limit: parsedLimit,
      },
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * Atomically approves a proposal and triggers immediate allowlisted execution.
 * Endpoint: POST /api/recommendations/:id/approve
 */
export async function approveRecommendation(req, res, next) {
  try {
    const { id } = req.params;

    // 1. Verify existence and tenant boundary
    const proposal = await prisma.actionProposal.findFirst({
      where: {
        id,
        email: {
          account: {
            userId: req.user.id,
          },
        },
      },
      include: {
        email: {
          select: {
            id: true,
            accountId: true,
            senderDomain: true,
          },
        },
      },
    });

    if (!proposal) {
      return sendError(res, {
        statusCode: 404,
        message: "Action proposal not found or does not belong to the current user.",
      });
    }

    // 2. Invariant Check (Rule 1 & Rule 2): Safety Engine DENY can NEVER be approved by a human
    if (proposal.decision === "DENY") {
      return sendError(res, {
        statusCode: 403,
        message:
          "Forbidden: Safety Engine vetoed this action with decision DENY (Rule 1 / Rule 2 Invariant). This proposal cannot be approved.",
      });
    }

    // 3. Atomic Concurrency Lock: Transition strictly from PROPOSED. Both REQUIRE_APPROVAL and
    // ALLOW_AUTO (cleared by the Safety Engine) are executed only after an explicit human click; nothing
    // is ever executed without one. DENY was rejected above and can never match this filter.
    const updateResult = await prisma.actionProposal.updateMany({
      where: {
        id,
        status: "PROPOSED",
        decision: { in: ["REQUIRE_APPROVAL", "ALLOW_AUTO"] },
        email: {
          account: {
            userId: req.user.id,
          },
        },
      },
      data: {
        status: "APPROVED",
      },
    });

    if (updateResult.count === 0) {
      return sendError(res, {
        statusCode: 409,
        message: "Proposal has already been processed or is not in an approvable state.",
      });
    }

    // Advisory sender memory: a human approval is a trust signal. Fire-and-forget by design — it can
    // never block or fail the approval, and the score never influences Safety Engine decisions.
    recordUserSignal(proposal.email.accountId, proposal.email.senderDomain, "USER_APPROVED");

    const isAsync =
      req.query.async === "true" ||
      req.body?.async === true ||
      req.headers["x-async-execution"] === "true";

    try {
      if (isAsync) {
        // 4. Enqueue to BullMQ actions queue with cryptographic idempotency key
        const queueResult = await enqueueActionJob({
          proposalId: id,
          actionType: proposal.proposedAction,
          userId: req.user.id,
          accountId: proposal.email.accountId,
          emailId: proposal.emailId,
        });

        if (queueResult.status === "ENQUEUED") {
          return sendSuccess(res, {
            statusCode: 202,
            message: `Action ${proposal.proposedAction} accepted and queued for execution.`,
            data: {
              jobId: queueResult.jobId,
              proposalId: id,
              idempotencyKey: queueResult.idempotencyKey,
              status: "ENQUEUED",
            },
          });
        }

        // Fallback if Redis queue was offline
        return sendSuccess(res, {
          message: `Action ${proposal.proposedAction} executed successfully.`,
          data: {
            proposal: queueResult.proposal,
            email: queueResult.emailRecord,
            auditLog: queueResult.auditLog,
          },
        });
      }

      // 4. Synchronous execution (Phase 2 backward compatibility)
      const execResult = await executeAction({
        accountId: proposal.email.accountId,
        emailId: proposal.emailId,
        actionType: proposal.proposedAction,
        proposalId: id,
      });

      return sendSuccess(res, {
        message: `Action ${proposal.proposedAction} executed successfully.`,
        data: {
          proposal: execResult.proposal,
          email: execResult.emailRecord,
          auditLog: execResult.auditLog,
        },
      });
    } catch (execError) {
      // The CAS above already moved the proposal to APPROVED. If the action could not be queued or
      // executed, release it back to PROPOSED so the user can retry instead of being stuck on a
      // permanent 409. A proposal that a concurrent worker already EXECUTED is left untouched.
      await prisma.actionProposal
        .updateMany({ where: { id, status: "APPROVED" }, data: { status: "PROPOSED" } })
        .catch(() => {});
      throw execError;
    }
  } catch (error) {
    return next(error);
  }
}

/**
 * Atomically rejects a proposal.
 * Endpoint: POST /api/recommendations/:id/reject
 */
export async function rejectRecommendation(req, res, next) {
  try {
    const { id } = req.params;

    // 1. Verify existence and tenant boundary
    const proposal = await prisma.actionProposal.findFirst({
      where: {
        id,
        email: {
          account: {
            userId: req.user.id,
          },
        },
      },
      include: {
        email: {
          select: { accountId: true, senderDomain: true },
        },
      },
    });

    if (!proposal) {
      return sendError(res, {
        statusCode: 404,
        message: "Action proposal not found or does not belong to the current user.",
      });
    }

    // 2. Atomic Concurrency Lock: Transition strictly from PROPOSED
    const updateResult = await prisma.actionProposal.updateMany({
      where: {
        id,
        status: "PROPOSED",
        email: {
          account: {
            userId: req.user.id,
          },
        },
      },
      data: {
        status: "REJECTED",
      },
    });

    if (updateResult.count === 0) {
      return sendError(res, {
        statusCode: 409,
        message: "Proposal has already been processed or is not in PROPOSED state.",
      });
    }

    recordUserSignal(proposal.email.accountId, proposal.email.senderDomain, "USER_REJECTED");

    const updatedProposal = await prisma.actionProposal.findUnique({ where: { id } });

    return sendSuccess(res, {
      message: "Action proposal rejected.",
      data: {
        proposal: updatedProposal,
      },
    });
  } catch (error) {
    return next(error);
  }
}

export default {
  listRecommendations,
  approveRecommendation,
  rejectRecommendation,
};

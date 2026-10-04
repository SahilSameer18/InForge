import prisma from "../lib/prisma.js";
import logger from "../utils/logger.js";

/**
 * ReplyRadar Service - Data Access Layer (Phase 4.1)
 *
 * Manages ReplyThread and DraftProposal records with strict multi-tenant
 * isolation, idempotency on (accountId, threadId), and zero-persistence body clearing.
 */

/**
 * Upserts a ReplyThread record for an account and thread.
 *
 * @param {Object} params
 * @param {string} params.accountId
 * @param {string} params.threadId
 * @param {string} params.latestEmailId
 * @param {"CRITICAL" | "TODAY" | "THIS_WEEK" | "FLEXIBLE"} [params.urgency="FLEXIBLE"]
 * @param {"NEEDS_REPLY" | "ANSWERED" | "DISMISSED"} [params.state="NEEDS_REPLY"]
 * @param {Date} params.lastInboundAt
 * @param {Date} [params.answeredAt]
 * @param {Date} [params.checkedAt]
 * @returns {Promise<import("@prisma/client").ReplyThread>}
 */
export async function upsertReplyThread({
  accountId,
  threadId,
  latestEmailId,
  urgency = "FLEXIBLE",
  state = "NEEDS_REPLY",
  lastInboundAt,
  answeredAt = null,
  checkedAt = null,
}) {
  return await prisma.replyThread.upsert({
    where: {
      accountId_threadId: {
        accountId,
        threadId,
      },
    },
    create: {
      accountId,
      threadId,
      latestEmailId,
      urgency,
      state,
      lastInboundAt: new Date(lastInboundAt),
      answeredAt: answeredAt ? new Date(answeredAt) : null,
      checkedAt: checkedAt ? new Date(checkedAt) : null,
    },
    update: {
      latestEmailId,
      urgency,
      state,
      lastInboundAt: new Date(lastInboundAt),
      ...(answeredAt !== undefined ? { answeredAt: answeredAt ? new Date(answeredAt) : null } : {}),
      ...(checkedAt !== undefined ? { checkedAt: checkedAt ? new Date(checkedAt) : null } : {}),
    },
    include: {
      draft: true,
    },
  });
}

/**
 * Retrieves a single ReplyThread with its associated DraftProposal.
 *
 * @param {string} accountId
 * @param {string} threadId
 * @returns {Promise<import("@prisma/client").ReplyThread | null>}
 */
export async function getReplyThread(accountId, threadId) {
  return await prisma.replyThread.findUnique({
    where: {
      accountId_threadId: {
        accountId,
        threadId,
      },
    },
    include: {
      draft: true,
    },
  });
}

/**
 * Lists ReplyThread records for an account, filtered by state.
 *
 * @param {string} accountId
 * @param {Object} [options]
 * @param {"NEEDS_REPLY" | "ANSWERED" | "DISMISSED"} [options.state="NEEDS_REPLY"]
 * @param {number} [options.limit=50]
 * @param {number} [options.offset=0]
 * @returns {Promise<import("@prisma/client").ReplyThread[]>}
 */
export async function listReplyThreads(accountId, { state = "NEEDS_REPLY", limit = 50, offset = 0 } = {}) {
  return await prisma.replyThread.findMany({
    where: {
      accountId,
      state,
    },
    include: {
      draft: true,
    },
    orderBy: [
      { lastInboundAt: "desc" },
    ],
    take: limit,
    skip: offset,
  });
}

/**
 * Updates the state and optional answered timestamp of a ReplyThread.
 *
 * @param {string} accountId
 * @param {string} threadId
 * @param {"NEEDS_REPLY" | "ANSWERED" | "DISMISSED"} state
 * @param {Date | null} [answeredAt=null]
 * @returns {Promise<import("@prisma/client").ReplyThread>}
 */
export async function updateReplyThreadState(accountId, threadId, state, answeredAt = null) {
  return await prisma.replyThread.update({
    where: {
      accountId_threadId: {
        accountId,
        threadId,
      },
    },
    data: {
      state,
      answeredAt: answeredAt ? new Date(answeredAt) : null,
      checkedAt: new Date(),
    },
    include: {
      draft: true,
    },
  });
}

/**
 * Upserts a DraftProposal for a ReplyThread (enforcing strictly ONE draft per thread).
 * If a draft already exists, updates it in-place.
 *
 * @param {string} replyThreadId
 * @param {Object} draftData
 * @param {"PROFESSIONAL" | "CASUAL" | "FORMAL" | "DIRECT"} [draftData.tone="PROFESSIONAL"]
 * @param {string} [draftData.subject=""]
 * @param {string} [draftData.body=""]
 * @param {string[]} [draftData.keyPoints=[]]
 * @param {number} [draftData.confidence=0]
 * @param {"GENERATING" | "GENERATED" | "FAILED" | "SAVED_TO_GMAIL" | "DISMISSED"} [draftData.status="GENERATING"]
 * @param {string | null} [draftData.failureCode=null]
 * @param {string | null} [draftData.gmailDraftId=null]
 * @returns {Promise<import("@prisma/client").DraftProposal>}
 */
export async function upsertDraftProposal(replyThreadId, draftData = {}) {
  const {
    tone = "PROFESSIONAL",
    subject = "",
    body = "",
    keyPoints = [],
    confidence = 0,
    status = "GENERATING",
    failureCode = null,
    gmailDraftId = null,
  } = draftData;

  return await prisma.draftProposal.upsert({
    where: {
      replyThreadId,
    },
    create: {
      replyThreadId,
      tone,
      subject,
      body,
      keyPoints,
      confidence,
      status,
      failureCode,
      gmailDraftId,
    },
    update: {
      tone,
      subject,
      body,
      keyPoints,
      confidence,
      status,
      failureCode,
      gmailDraftId,
    },
  });
}

/**
 * Clears the body content of a DraftProposal to enforce the Zero-Persistence Invariant
 * when a draft is pushed to Gmail or dismissed.
 *
 * @param {string} replyThreadId
 * @returns {Promise<import("@prisma/client").DraftProposal>}
 */
export async function clearDraftProposalBody(replyThreadId) {
  return await prisma.draftProposal.update({
    where: {
      replyThreadId,
    },
    data: {
      body: "",
    },
  });
}

/**
 * Dismisses a ReplyThread and purges any stored draft body text.
 *
 * @param {string} accountId
 * @param {string} threadId
 * @returns {Promise<import("@prisma/client").ReplyThread>}
 */
export async function dismissReplyThread(accountId, threadId) {
  return await prisma.$transaction(async (tx) => {
    const thread = await tx.replyThread.update({
      where: {
        accountId_threadId: {
          accountId,
          threadId,
        },
      },
      data: {
        state: "DISMISSED",
        checkedAt: new Date(),
      },
    });

    await tx.draftProposal.updateMany({
      where: {
        replyThreadId: thread.id,
      },
      data: {
        status: "DISMISSED",
        body: "",
      },
    });

    return thread;
  });
}

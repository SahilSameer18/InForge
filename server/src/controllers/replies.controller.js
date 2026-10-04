import prisma from "../lib/prisma.js";
import { sendSuccess, sendError } from "../utils/response.js";
import {
  listReplyCandidates,
  getReplyThread,
  enqueueReplyDraftGeneration,
  saveDraftToGmail,
  dismissReplyThread,
} from "../services/replyRadar.service.js";

/**
 * Resolves and authorizes an EmailAccount for the current authenticated user.
 *
 * @param {string} userId
 * @param {string} [providedAccountId]
 * @returns {Promise<string|null>}
 */
async function resolveUserAccountId(userId, providedAccountId = null) {
  if (providedAccountId) {
    const account = await prisma.emailAccount.findFirst({
      where: { id: providedAccountId, userId },
      select: { id: true },
    });
    return account ? account.id : null;
  }

  const primary = await prisma.emailAccount.findFirst({
    where: { userId, status: "CONNECTED" },
    select: { id: true },
  });
  return primary ? primary.id : null;
}

/**
 * GET /api/replies
 * Lists threads that require a reply for the user's connected mailbox.
 * Executes lazy state inspection and deterministic urgency sorting.
 */
export async function getReplyThreads(req, res, next) {
  try {
    const { accountId: queryAccountId, urgency, limit = 50, offset = 0 } = req.query;

    const accountId = await resolveUserAccountId(req.user.id, queryAccountId);
    if (!accountId) {
      return sendError(res, {
        statusCode: 404,
        message: "No connected email account found for user.",
      });
    }

    const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100);
    const parsedOffset = Math.max(parseInt(offset, 10) || 0, 0);

    const result = await listReplyCandidates(accountId, {
      urgency: urgency || null,
      limit: parsedLimit,
      offset: parsedOffset,
    });

    return sendSuccess(res, {
      statusCode: 200,
      message: "Reply candidate threads retrieved successfully.",
      data: {
        threads: result.threads,
        total: result.total,
        limit: parsedLimit,
        offset: parsedOffset,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/replies/:threadId
 * Retrieves summary, urgency, and draft status for a specific thread.
 * Used for polling after draft generation.
 */
export async function getReplyThreadDetail(req, res, next) {
  try {
    const { threadId } = req.params;
    const { accountId: queryAccountId } = req.query;

    const accountId = await resolveUserAccountId(req.user.id, queryAccountId);
    if (!accountId) {
      return sendError(res, {
        statusCode: 404,
        message: "No connected email account found for user.",
      });
    }

    const thread = await prisma.replyThread.findFirst({
      where: {
        threadId,
        account: { userId: req.user.id },
      },
      include: {
        draft: true,
      },
    });

    if (!thread) {
      return sendError(res, {
        statusCode: 404,
        message: `Reply thread '${threadId}' not found.`,
      });
    }

    return sendSuccess(res, {
      statusCode: 200,
      message: "Reply thread details retrieved successfully.",
      data: thread,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/replies/:threadId/generate
 * Enqueues asynchronous AI draft generation for a thread.
 * Returns HTTP 202 Accepted with GENERATING status.
 */
export async function generateReplyDraft(req, res, next) {
  try {
    const { threadId } = req.params;
    const { accountId: bodyAccountId, tone = "PROFESSIONAL" } = req.body || {};

    const accountId = await resolveUserAccountId(req.user.id, bodyAccountId);
    if (!accountId) {
      return sendError(res, {
        statusCode: 404,
        message: "No connected email account found for user.",
      });
    }

    const allowedTones = ["PROFESSIONAL", "CASUAL", "FORMAL", "DIRECT"];
    if (tone && !allowedTones.includes(tone)) {
      return sendError(res, {
        statusCode: 400,
        message: `Invalid tone '${tone}'. Allowed tones: ${allowedTones.join(", ")}`,
      });
    }

    const result = await enqueueReplyDraftGeneration({
      accountId,
      threadId,
      tone,
      userId: req.user.id,
    });

    return sendSuccess(res, {
      statusCode: 202,
      message: "AI reply draft generation initiated.",
      data: result,
    });
  } catch (error) {
    if (error.statusCode === 429) {
      return sendError(res, {
        statusCode: 429,
        message: error.message,
        errors: [{ message: error.message }],
      });
    }
    next(error);
  }
}

/**
 * POST /api/replies/:threadId/save-draft
 * Pushes draft to native Gmail Drafts via users.drafts.create.
 * Clears stored body text from database immediately (Zero-Persistence).
 */
export async function saveDraft(req, res, next) {
  try {
    const { threadId } = req.params;
    const { accountId: bodyAccountId, subject, body } = req.body || {};

    const accountId = await resolveUserAccountId(req.user.id, bodyAccountId);
    if (!accountId) {
      return sendError(res, {
        statusCode: 404,
        message: "No connected email account found for user.",
      });
    }

    const result = await saveDraftToGmail({
      accountId,
      threadId,
      userId: req.user.id,
      userEditedSubject: subject || null,
      userEditedBody: body || null,
    });

    return sendSuccess(res, {
      statusCode: 200,
      message: "Reply draft successfully saved to Gmail Drafts.",
      data: result,
    });
  } catch (error) {
    if (error.statusCode === 400 || error.statusCode === 404) {
      return sendError(res, {
        statusCode: error.statusCode,
        message: error.message,
        errors: [{ message: error.message }],
      });
    }
    next(error);
  }
}

/**
 * DELETE /api/replies/:threadId/dismiss
 * Marks thread as DISMISSED and purges any draft body text.
 */
export async function dismissThread(req, res, next) {
  try {
    const { threadId } = req.params;
    const { accountId: queryAccountId } = req.query;

    const accountId = await resolveUserAccountId(req.user.id, queryAccountId);
    if (!accountId) {
      return sendError(res, {
        statusCode: 404,
        message: "No connected email account found for user.",
      });
    }

    const thread = await prisma.replyThread.findFirst({
      where: {
        threadId,
        accountId,
      },
    });

    if (!thread) {
      return sendError(res, {
        statusCode: 404,
        message: `Reply thread '${threadId}' not found.`,
      });
    }

    await dismissReplyThread(accountId, threadId);

    return sendSuccess(res, {
      statusCode: 200,
      message: "Reply thread dismissed successfully.",
      data: {
        threadId,
        state: "DISMISSED",
      },
    });
  } catch (error) {
    next(error);
  }
}

export default {
  getReplyThreads,
  getReplyThreadDetail,
  generateReplyDraft,
  saveDraft,
  dismissThread,
};

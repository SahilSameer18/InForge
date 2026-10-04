import prisma from "../lib/prisma.js";
import { sendSuccess, sendError } from "../utils/response.js";
import {
  listSenderProfiles,
  setSenderOverride,
  isValidSenderDomain,
} from "../services/trustScore.service.js";

/**
 * Resolves an authorized EmailAccount ID for the authenticated user.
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
 * GET /api/senders
 * Lists paginated sender profiles (advisory trust scores, received counts, overrides).
 */
export async function getSenderProfiles(req, res, next) {
  try {
    const { accountId: queryAccountId, limit = 50, offset = 0, search } = req.query;

    const accountId = await resolveUserAccountId(req.user.id, queryAccountId);
    if (!accountId) {
      return sendError(res, {
        statusCode: 404,
        message: "No connected email account found for user.",
      });
    }

    const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100);
    const parsedOffset = Math.max(parseInt(offset, 10) || 0, 0);

    const { profiles, total } = await listSenderProfiles(accountId, {
      limit: parsedLimit,
      offset: parsedOffset,
      search: typeof search === "string" && search.trim() ? search.trim().slice(0, 100) : null,
    });

    return sendSuccess(res, {
      statusCode: 200,
      message: "Sender profiles retrieved successfully.",
      data: {
        profiles,
        total,
        limit: parsedLimit,
        offset: parsedOffset,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * PUT /api/senders/:domain/override
 * Sets or clears an explicit override on a sender domain (ALWAYS_TRUST | ALWAYS_PROTECT | null).
 */
export async function updateSenderOverride(req, res, next) {
  try {
    const { domain } = req.params;
    const { override, accountId: bodyAccountId } = req.body || {};

    const accountId = await resolveUserAccountId(req.user.id, bodyAccountId);
    if (!accountId) {
      return sendError(res, {
        statusCode: 404,
        message: "No connected email account found for user.",
      });
    }

    const cleanDomain = String(domain || "").toLowerCase().trim();
    if (!isValidSenderDomain(cleanDomain)) {
      return sendError(res, {
        statusCode: 400,
        message: "Invalid domain parameter format.",
      });
    }

    const allowedOverrides = ["ALWAYS_TRUST", "ALWAYS_PROTECT", null];
    if (override !== undefined && !allowedOverrides.includes(override)) {
      return sendError(res, {
        statusCode: 400,
        message: "Invalid override. Allowed values: ALWAYS_TRUST, ALWAYS_PROTECT, or null.",
      });
    }

    const updatedProfile = await setSenderOverride(accountId, cleanDomain, override ?? null);

    return sendSuccess(res, {
      statusCode: 200,
      message: override
        ? `Sender override set to '${override}' for domain '${cleanDomain}'.`
        : `Sender override cleared for domain '${cleanDomain}'.`,
      data: updatedProfile,
    });
  } catch (error) {
    if (error?.statusCode === 400) {
      return sendError(res, { statusCode: 400, message: error.message });
    }
    next(error);
  }
}

export default {
  getSenderProfiles,
  updateSenderOverride,
};

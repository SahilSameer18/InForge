import prisma from "../lib/prisma.js";
import { getAuthenticatedClient, fetchMessageBody } from "../services/gmail.service.js";
import { sendSuccess, sendError } from "../utils/response.js";

/**
 * Attaches the advisory sender-memory profile (trust score, interaction count, user override) to
 * emails with ONE batched query. Returns the emails unchanged when no profile exists yet, so the UI
 * can show "no history" instead of inventing a score. Trust is display-only and never affects safety.
 *
 * @param {string} accountId
 * @param {Array<{ senderDomain: string }>} emails
 * @returns {Promise<Array<Object>>}
 */
async function withSenderProfiles(accountId, emails) {
  if (emails.length === 0) return emails;

  const domains = [...new Set(emails.map((e) => String(e.senderDomain || "").toLowerCase()).filter(Boolean))];
  const profiles = await prisma.senderProfile.findMany({
    where: { accountId, senderDomain: { in: domains } },
    select: { senderDomain: true, trustScore: true, totalReceived: true, userOverride: true },
  });
  const byDomain = new Map(profiles.map((p) => [p.senderDomain, p]));

  return emails.map((email) => {
    const profile = byDomain.get(String(email.senderDomain || "").toLowerCase());
    return profile
      ? {
          ...email,
          senderProfile: {
            trustScore: profile.trustScore,
            totalReceived: profile.totalReceived,
            userOverride: profile.userOverride,
          },
        }
      : email;
  });
}

/**
 * Retrieves a paginated, filterable list of emails for an account.
 * Defaults to the active account from session context (req.account.id).
 *
 * Endpoint: GET /api/emails
 */
export async function listEmails(req, res, next) {
  try {
    const query = req.validatedQuery || req.query;
    const { accountId, category, search, cursor, limit } = query;

    const targetAccountId = accountId || req.account?.id;

    if (!targetAccountId) {
      return sendError(res, {
        statusCode: 400,
        message: "No email account specified or active in session.",
        errors: [{ message: "accountId must be provided in query or resolved from session" }],
      });
    }

    // Verify account ownership
    const account = await prisma.emailAccount.findFirst({
      where: {
        id: targetAccountId,
        userId: req.user.id,
      },
    });

    if (!account) {
      return sendError(res, {
        statusCode: 404,
        message: "Email account not found or does not belong to the current user.",
        errors: [{ message: `Account ${targetAccountId} unauthorized for user ${req.user.id}` }],
      });
    }

    // Build filter query
    const where = {
      accountId: targetAccountId,
    };

    if (category && category !== "ALL") {
      where.category = category;
    }

    if (search && search.trim().length > 0) {
      const term = search.trim();
      where.OR = [
        { subject: { contains: term, mode: "insensitive" } },
        { sender: { contains: term, mode: "insensitive" } },
        { snippet: { contains: term, mode: "insensitive" } },
      ];
    }

    // Execute cursor pagination
    const take = limit + 1;
    const queryOptions = {
      where,
      orderBy: [
        { receivedAt: "desc" },
        { id: "desc" },
      ],
      take,
    };

    if (cursor) {
      queryOptions.cursor = { id: cursor };
      queryOptions.skip = 1;
    }

    const records = await prisma.emailRecord.findMany(queryOptions);

    const hasNextPage = records.length > limit;
    const pageRecords = hasNextPage ? records.slice(0, limit) : records;
    const emails = await withSenderProfiles(targetAccountId, pageRecords);
    const nextCursor = hasNextPage && emails.length > 0 ? emails[emails.length - 1].id : null;

    return sendSuccess(res, {
      message: "Emails retrieved successfully",
      data: {
        emails,
        pagination: {
          limit,
          nextCursor,
          hasNextPage,
          totalReturned: emails.length,
        },
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Retrieves metadata, headers, snippet, and classification tags for a specific email.
 *
 * Endpoint: GET /api/emails/:id
 */
export async function getEmailById(req, res, next) {
  try {
    const params = req.validatedParams || req.params;
    const { id } = params;

    const email = await prisma.emailRecord.findUnique({
      where: { id },
      include: {
        account: {
          select: {
            id: true,
            userId: true,
            status: true,
          },
        },
      },
    });

    if (!email || email.account?.userId !== req.user.id) {
      return sendError(res, {
        statusCode: 404,
        message: "Email message not found.",
        errors: [{ message: `Message ${id} not found for current user` }],
      });
    }

    // Omit sensitive internal relations from public response
    const { account, ...emailData } = email;
    const [enriched] = await withSenderProfiles(email.accountId, [emailData]);

    return sendSuccess(res, {
      message: "Email details retrieved successfully",
      data: {
        email: enriched,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Proxies the full sanitized HTML / plain text email body on demand from Gmail.
 * Guarantees ZERO database writes or persistence of body content.
 *
 * Endpoint: GET /api/emails/:id/body
 */
export async function getEmailBody(req, res, next) {
  try {
    const params = req.validatedParams || req.params;
    const { id } = params;

    const email = await prisma.emailRecord.findUnique({
      where: { id },
      include: {
        account: {
          select: {
            id: true,
            userId: true,
            status: true,
          },
        },
      },
    });

    if (!email || email.account?.userId !== req.user.id) {
      return sendError(res, {
        statusCode: 404,
        message: "Email message not found.",
        errors: [{ message: `Message ${id} not found for current user` }],
      });
    }

    if (email.account.status === "DISCONNECTED") {
      return sendError(res, {
        statusCode: 403,
        message: "Cannot proxy email body for a disconnected account. Please reconnect.",
        errors: [{ message: "Email account status is DISCONNECTED" }],
      });
    }

    // Get authenticated Google OAuth2 client with auto-refresh
    const client = await getAuthenticatedClient(email.accountId);

    // Fetch full body live from Gmail API in memory (zero DB persistence)
    const bodyResult = await fetchMessageBody(client, email.id, email.accountId);

    return sendSuccess(res, {
      message: "Email body fetched live from Gmail",
      data: {
        id: email.id,
        body: bodyResult.body,
        format: bodyResult.format,
      },
    });
  } catch (error) {
    next(error);
  }
}

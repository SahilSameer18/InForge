import { sendSuccess, sendError } from "../utils/response.js";
import prisma from "../lib/prisma.js";
import {
  getUnsubscribeDetails,
  createUnsubscribeRequest,
} from "../services/unsubscribe.service.js";

/**
 * GET /api/unsubscribe/:emailId/options
 * Inspects an email and returns available unsubscription mechanisms (RFC 2369, RFC 8058, mailto).
 */
export async function getOptions(req, res, next) {
  try {
    const { emailId } = req.params;
    const userId = req.user.id;

    const details = await getUnsubscribeDetails(emailId, userId);

    return sendSuccess(res, {
      message: "Unsubscribe options retrieved successfully",
      data: details,
    });
  } catch (error) {
    if (error.statusCode === 404) {
      return sendError(res, {
        statusCode: 404,
        message: error.message,
        errors: [{ message: error.message }],
      });
    }
    return next(error);
  }
}

/**
 * POST /api/unsubscribe/:emailId/confirm
 * User explicitly confirms unsubscription. Enqueues background worker job.
 */
export async function confirmUnsubscribe(req, res, next) {
  try {
    const { emailId } = req.params;
    const { mechanism } = req.body;
    const userId = req.user.id;

    const result = await createUnsubscribeRequest(emailId, userId, mechanism);

    return sendSuccess(res, {
      statusCode: 202,
      message: "Unsubscription request confirmed and queued for execution",
      data: {
        requestId: result.request.id,
        emailId,
        mechanism: result.request.mechanism,
        status: result.request.status,
        jobId: result.jobId,
      },
    });
  } catch (error) {
    if (error.statusCode === 404) {
      return sendError(res, {
        statusCode: 404,
        message: error.message,
        errors: [{ message: error.message }],
      });
    }
    return next(error);
  }
}

/**
 * GET /api/unsubscribe/:emailId/status
 * Queries the active status of an unsubscription request for this email.
 */
export async function getStatus(req, res, next) {
  try {
    const { emailId } = req.params;
    const userId = req.user.id;

    const email = await prisma.emailRecord.findUnique({
      where: { id: emailId },
      include: {
        account: true,
        unsubscribeRequests: {
          orderBy: { id: "desc" },
          take: 1,
        },
      },
    });

    if (!email || email.account.userId !== userId) {
      return sendError(res, {
        statusCode: 404,
        message: "Email not found or access denied",
        errors: [{ message: "Email not found or access denied" }],
      });
    }

    const latestRequest = email.unsubscribeRequests?.[0] || null;

    return sendSuccess(res, {
      message: "Unsubscribe status retrieved successfully",
      data: {
        emailId,
        hasRequest: Boolean(latestRequest),
        request: latestRequest,
      },
    });
  } catch (error) {
    return next(error);
  }
}

export default {
  getOptions,
  confirmUnsubscribe,
  getStatus,
};

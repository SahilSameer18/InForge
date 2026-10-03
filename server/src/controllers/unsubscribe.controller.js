import { sendSuccess, sendError } from "../utils/response.js";
import {
  getUnsubscribeDetails,
  getUnsubscribeStatus,
  createUnsubscribeRequest,
} from "../services/unsubscribe.service.js";

const GMAIL_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const CLIENT_ERROR_STATUSES = [400, 404, 409, 422, 502, 503];

/**
 * Maps service-level client errors (carrying a statusCode) to their HTTP response; anything
 * unexpected goes to the centralized error handler so details stay gated by DEBUG_ERRORS.
 */
function respondOrForward(res, next, error) {
  if (CLIENT_ERROR_STATUSES.includes(error?.statusCode)) {
    return sendError(res, {
      statusCode: error.statusCode,
      message: error.message,
      errors: [{ message: error.message }],
    });
  }
  return next(error);
}

function rejectInvalidEmailId(res, emailId) {
  if (!GMAIL_ID_PATTERN.test(String(emailId || ""))) {
    sendError(res, { statusCode: 400, message: "Invalid email id." });
    return true;
  }
  return false;
}

/**
 * GET /api/unsubscribe/:emailId/options
 * Inspects an email and returns available unsubscription mechanisms (RFC 2369, RFC 8058, mailto).
 */
export async function getOptions(req, res, next) {
  try {
    const { emailId } = req.params;
    if (rejectInvalidEmailId(res, emailId)) return undefined;

    const details = await getUnsubscribeDetails(emailId, req.user.id);

    return sendSuccess(res, {
      message: "Unsubscribe options retrieved successfully",
      data: details,
    });
  } catch (error) {
    return respondOrForward(res, next, error);
  }
}

/**
 * POST /api/unsubscribe/:emailId/confirm
 * User explicitly confirms unsubscription. Enqueues a background worker job.
 */
export async function confirmUnsubscribe(req, res, next) {
  try {
    const { emailId } = req.params;
    if (rejectInvalidEmailId(res, emailId)) return undefined;

    const mechanism = typeof req.body?.mechanism === "string" ? req.body.mechanism : null;
    const result = await createUnsubscribeRequest(emailId, req.user.id, mechanism);

    return sendSuccess(res, {
      statusCode: result.alreadyExecuted ? 200 : 202,
      message: result.alreadyExecuted
        ? "Already unsubscribed from this sender."
        : "Unsubscription request confirmed and queued for execution",
      data: {
        requestId: result.request.id,
        emailId,
        mechanism: result.request.mechanism,
        status: result.request.status,
        jobId: result.jobId,
        alreadyExecuted: Boolean(result.alreadyExecuted),
      },
    });
  } catch (error) {
    return respondOrForward(res, next, error);
  }
}

/**
 * GET /api/unsubscribe/:emailId/status
 * Queries the active status of an unsubscription request for this email.
 */
export async function getStatus(req, res, next) {
  try {
    const { emailId } = req.params;
    if (rejectInvalidEmailId(res, emailId)) return undefined;

    const status = await getUnsubscribeStatus(emailId, req.user.id);

    return sendSuccess(res, {
      message: "Unsubscribe status retrieved successfully",
      data: status,
    });
  } catch (error) {
    return respondOrForward(res, next, error);
  }
}

export default {
  getOptions,
  confirmUnsubscribe,
  getStatus,
};

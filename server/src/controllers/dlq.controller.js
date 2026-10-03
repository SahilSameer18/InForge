import { sendSuccess, sendError } from "../utils/response.js";
import dlqService from "../services/dlq.service.js";

/**
 * Dead-Letter Queue admin controller. Mounted behind authMiddleware + requireAdmin.
 *
 * Client errors raised by the service (statusCode 400 for unknown queue / bad job id) are mapped
 * to their HTTP status; anything unexpected is delegated to the centralized error handler so
 * error details stay gated by DEBUG_ERRORS like every other endpoint.
 */
function respondOrForward(res, next, error) {
  if (error?.statusCode === 400) {
    return sendError(res, { statusCode: 400, message: error.message });
  }
  return next(error);
}

/**
 * Lists all dead-lettered / failed jobs with pagination.
 * Supports filtering by ?queue=sync|classify|actions|unsubscribe|maintenance
 *
 * GET /api/admin/queues/failed
 */
export async function listFailedJobs(req, res, next) {
  try {
    const { queue, limit, offset } = req.query;
    const result = await dlqService.getFailedJobs({
      queueName: typeof queue === "string" && queue ? queue : null,
      limit: limit ? Number(limit) : 20,
      offset: offset ? Number(offset) : 0,
    });

    return sendSuccess(res, {
      message: "Failed jobs retrieved successfully",
      data: result,
    });
  } catch (error) {
    return respondOrForward(res, next, error);
  }
}

/**
 * Returns aggregated failure metrics across all queues.
 *
 * GET /api/admin/queues/failed/summary
 */
export async function getDLQSummary(req, res, next) {
  try {
    const summary = await dlqService.getDLQSummary();
    return sendSuccess(res, {
      message: "Dead-Letter Queue summary retrieved successfully",
      data: summary,
    });
  } catch (error) {
    return respondOrForward(res, next, error);
  }
}

/**
 * Returns diagnostic metadata and stack trace for a specific failed job.
 *
 * GET /api/admin/queues/failed/:queue/:id
 */
export async function getFailedJobDetails(req, res, next) {
  try {
    const { queue, id } = req.params;
    const job = await dlqService.getFailedJobById(queue, id);

    if (!job) {
      return sendError(res, {
        statusCode: 404,
        message: `Failed job ${id} not found in queue '${queue}'.`,
      });
    }

    return sendSuccess(res, {
      message: "Failed job details retrieved successfully",
      data: job,
    });
  } catch (error) {
    return respondOrForward(res, next, error);
  }
}

/**
 * Replays a failed job back to its origin queue.
 *
 * POST /api/admin/queues/failed/:queue/:id/retry
 */
export async function retryFailedJob(req, res, next) {
  try {
    const { queue, id } = req.params;
    const result = await dlqService.replayFailedJob(queue, id);

    return sendSuccess(res, {
      message: `Job ${id} re-queued successfully in '${queue}'`,
      data: result,
    });
  } catch (error) {
    if (error.message?.includes("not found")) {
      return sendError(res, { statusCode: 404, message: error.message });
    }
    return respondOrForward(res, next, error);
  }
}

/**
 * Permanently deletes a dead job from DLQ storage and BullMQ.
 *
 * DELETE /api/admin/queues/failed/:queue/:id
 */
export async function purgeFailedJob(req, res, next) {
  try {
    const { queue, id } = req.params;
    const result = await dlqService.purgeFailedJob(queue, id);

    return sendSuccess(res, {
      message: `Job ${id} permanently purged from '${queue}'`,
      data: result,
    });
  } catch (error) {
    return respondOrForward(res, next, error);
  }
}

export default {
  listFailedJobs,
  getDLQSummary,
  getFailedJobDetails,
  retryFailedJob,
  purgeFailedJob,
};

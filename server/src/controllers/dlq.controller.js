import { sendSuccess, sendError } from "../utils/response.js";
import dlqService from "../services/dlq.service.js";

/**
 * Lists all dead-lettered / failed jobs with pagination.
 * Supports filtering by ?queue=sync|classify|actions|unsubscribe|maintenance
 *
 * GET /api/admin/queues/failed
 */
export async function listFailedJobs(req, res) {
  try {
    const { queue, limit, offset } = req.query;
    const result = await dlqService.getFailedJobs({
      queueName: queue || null,
      limit: limit ? Number(limit) : 20,
      offset: offset ? Number(offset) : 0,
    });

    return sendSuccess(res, {
      message: "Failed jobs retrieved successfully",
      data: result,
    });
  } catch (error) {
    return sendError(res, {
      statusCode: 500,
      message: "Failed to retrieve failed queue jobs",
      errors: [{ message: error.message }],
    });
  }
}

/**
 * Returns aggregated failure metrics across all queues.
 *
 * GET /api/admin/queues/failed/summary
 */
export async function getDLQSummary(req, res) {
  try {
    const summary = await dlqService.getDLQSummary();
    return sendSuccess(res, {
      message: "Dead-Letter Queue summary retrieved successfully",
      data: summary,
    });
  } catch (error) {
    return sendError(res, {
      statusCode: 500,
      message: "Failed to retrieve DLQ summary",
      errors: [{ message: error.message }],
    });
  }
}

/**
 * Returns diagnostic metadata and stack trace for a specific failed job.
 *
 * GET /api/admin/queues/failed/:queue/:id
 */
export async function getFailedJobDetails(req, res) {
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
    return sendError(res, {
      statusCode: 500,
      message: "Failed to retrieve job details",
      errors: [{ message: error.message }],
    });
  }
}

/**
 * Replays a failed job back to its origin queue.
 *
 * POST /api/admin/queues/failed/:queue/:id/retry
 */
export async function retryFailedJob(req, res) {
  try {
    const { queue, id } = req.params;
    const result = await dlqService.replayFailedJob(queue, id);

    return sendSuccess(res, {
      message: `Job ${id} re-queued successfully in '${queue}'`,
      data: result,
    });
  } catch (error) {
    const isNotFound = error.message?.includes("not found");
    return sendError(res, {
      statusCode: isNotFound ? 404 : 500,
      message: error.message || "Failed to retry job",
      errors: [{ message: error.message }],
    });
  }
}

/**
 * Permanently deletes a dead job from DLQ storage and BullMQ.
 *
 * DELETE /api/admin/queues/failed/:queue/:id
 */
export async function purgeFailedJob(req, res) {
  try {
    const { queue, id } = req.params;
    const result = await dlqService.purgeFailedJob(queue, id);

    return sendSuccess(res, {
      message: `Job ${id} permanently purged from '${queue}'`,
      data: result,
    });
  } catch (error) {
    return sendError(res, {
      statusCode: 500,
      message: "Failed to purge dead job",
      errors: [{ message: error.message }],
    });
  }
}

export default {
  listFailedJobs,
  getDLQSummary,
  getFailedJobDetails,
  retryFailedJob,
  purgeFailedJob,
};

import { getQueue, getActionsQueue, getSyncQueue, getClassifyQueue, getUnsubscribeQueue, getMaintenanceQueue } from "./queue.service.js";
import { QUEUE_NAMES, JITTER_BACKOFF } from "../config/queue.config.js";
import { getRedisClient } from "../config/redis.js";
import { isPermanentError, classifyError } from "../utils/retryStrategy.js";

/**
 * InForge Dead-Letter Queue (DLQ) & Reliability Service
 *
 * Manages exhausted and unrecoverable failed jobs across BullMQ queues.
 * Stores structured diagnostic metadata in Redis for auditing, provides administrative
 * inspection, and supports safe manual or automated replay.
 */

const DLQ_INDEX_KEY = "dlq:index";
const DLQ_RECORD_PREFIX = "dlq:records:";
const DLQ_RETENTION_SECONDS = 604800; // 7 days retention
const JOB_ID_PATTERN = /^[A-Za-z0-9:_.-]{1,128}$/;

/**
 * Rejects queue names / job ids that are not part of this application's fixed queue set.
 * getQueue() lazily creates a BullMQ Queue (plus a dedicated Redis connection) for ANY name, so
 * unvalidated input from the admin API could be abused to spawn arbitrary queues and connections.
 */
function assertKnownQueue(queueName) {
  if (!Object.values(QUEUE_NAMES).includes(queueName)) {
    const error = new Error(
      `Unknown queue '${String(queueName).slice(0, 64)}'. Valid queues: ${Object.values(QUEUE_NAMES).join(", ")}.`
    );
    error.statusCode = 400;
    throw error;
  }
}

function assertValidJobId(jobId) {
  if (typeof jobId !== "string" || !JOB_ID_PATTERN.test(jobId)) {
    const error = new Error("Invalid job id.");
    error.statusCode = 400;
    throw error;
  }
}

/**
 * Records diagnostic metadata for an exhausted or dead-lettered job into Redis.
 *
 * @param {string} queueName
 * @param {import("bullmq").Job|Object} job
 * @param {Error|Object|string} error
 * @returns {Promise<Object>} Persisted DLQ record
 */
export async function recordDeadLetterJob(queueName, job, error) {
  const redis = getRedisClient();
  const jobId = String(job.id || Date.now());
  const errorObj = error instanceof Error ? error : new Error(String(error?.message || error));

  const record = {
    id: jobId,
    queueName,
    jobId,
    jobName: job.name || "unknown",
    payload: job.data || {},
    errorName: errorObj.name || "Error",
    errorMessage: errorObj.message || "Unknown error",
    stackTrace: errorObj.stack || null,
    errorType: classifyError(errorObj),
    isPermanent: isPermanentError(errorObj),
    failedAt: new Date().toISOString(),
    timestamp: Date.now(),
    attemptsMade: job.attemptsMade || 1,
    status: "DEAD_LETTER",
  };

  if (redis) {
    const recordKey = `${DLQ_RECORD_PREFIX}${queueName}:${jobId}`;
    await redis.set(recordKey, JSON.stringify(record), "EX", DLQ_RETENTION_SECONDS);
    await redis.zadd(DLQ_INDEX_KEY, Date.now(), `${queueName}:${jobId}`);
  }

  console.warn(
    `🚨 [DLQ] Job ${jobId} in queue '${queueName}' moved to Dead-Letter Queue. Reason: ${record.errorMessage}`
  );

  return record;
}

/**
 * Retrieves paginated failed / dead-letter jobs.
 * Supports filtering by a specific queue or querying across all queues.
 *
 * @param {Object} [params={}]
 * @param {string} [params.queueName] - Specific queue identifier
 * @param {number} [params.limit=20] - Max jobs to return
 * @param {number} [params.offset=0] - Offset for pagination
 * @returns {Promise<{ total: number, limit: number, offset: number, jobs: Array<Object> }>}
 */
export async function getFailedJobs({ queueName = null, limit = 20, offset = 0 } = {}) {
  const numLimit = Math.min(100, Math.max(1, Number(limit) || 20));
  const numOffset = Math.max(0, Number(offset) || 0);
  const redis = getRedisClient();

  // Scenario A: Filtered by specific queue
  if (queueName) {
    assertKnownQueue(queueName);
    const queue = getQueue(queueName);
    if (!queue) {
      return { total: 0, limit: numLimit, offset: numOffset, jobs: [] };
    }

    try {
      const [failedCount, bullmqJobs] = await Promise.all([
        queue.getFailedCount(),
        queue.getFailed(numOffset, numOffset + numLimit - 1),
      ]);

      const jobs = await Promise.all(
        bullmqJobs.map(async (job) => {
          let extra = null;
          if (redis) {
            const raw = await redis.get(`${DLQ_RECORD_PREFIX}${queueName}:${job.id}`);
            if (raw) {
              try {
                extra = JSON.parse(raw);
              } catch {}
            }
          }

          return {
            id: String(job.id),
            queueName,
            name: job.name,
            data: job.data,
            failedReason: job.failedReason || extra?.errorMessage || null,
            stacktrace: job.stacktrace || (extra?.stackTrace ? [extra.stackTrace] : []),
            attemptsMade: job.attemptsMade,
            timestamp: job.timestamp,
            finishedOn: job.finishedOn,
            errorType: extra?.errorType || "UNKNOWN",
            isPermanent: extra?.isPermanent || false,
            dlqRecord: extra,
          };
        })
      );

      return {
        total: failedCount,
        limit: numLimit,
        offset: numOffset,
        jobs,
      };
    } catch (err) {
      console.error(`❌ [DLQ] Error fetching failed jobs for queue '${queueName}':`, err.message);
      return { total: 0, limit: numLimit, offset: numOffset, jobs: [], error: err.message };
    }
  }

  // Scenario B: Global query across all queues
  const targetQueues = Object.values(QUEUE_NAMES);
  let totalAcrossQueues = 0;
  const allJobs = [];

  for (const qName of targetQueues) {
    const q = getQueue(qName);
    if (!q) continue;

    try {
      const count = await q.getFailedCount();
      totalAcrossQueues += count;

      if (count > 0) {
        const jobs = await q.getFailed(0, numLimit + numOffset);
        for (const job of jobs) {
          allJobs.push({
            id: String(job.id),
            queueName: qName,
            name: job.name,
            data: job.data,
            failedReason: job.failedReason,
            attemptsMade: job.attemptsMade,
            timestamp: job.timestamp || Date.now(),
            finishedOn: job.finishedOn || Date.now(),
          });
        }
      }
    } catch {}
  }

  // Check Redis DLQ index if BullMQ returned 0 jobs but records exist in Redis
  if (allJobs.length === 0 && redis) {
    try {
      const indexMembers = await redis.zrevrange(DLQ_INDEX_KEY, numOffset, numOffset + numLimit - 1);
      const totalInIndex = await redis.zcard(DLQ_INDEX_KEY);

      for (const member of indexMembers) {
        const raw = await redis.get(`${DLQ_RECORD_PREFIX}${member}`);
        if (raw) {
          try {
            allJobs.push(JSON.parse(raw));
          } catch {}
        }
      }

      return {
        total: totalInIndex,
        limit: numLimit,
        offset: numOffset,
        jobs: allJobs,
      };
    } catch {}
  }

  // Sort by failure timestamp descending
  allJobs.sort((a, b) => (b.finishedOn || b.timestamp || 0) - (a.finishedOn || a.timestamp || 0));
  const paginated = allJobs.slice(numOffset, numOffset + numLimit);

  return {
    total: totalAcrossQueues || allJobs.length,
    limit: numLimit,
    offset: numOffset,
    jobs: paginated,
  };
}

/**
 * Retrieves details for a specific failed job.
 *
 * @param {string} queueName
 * @param {string} jobId
 * @returns {Promise<Object|null>}
 */
export async function getFailedJobById(queueName, jobId) {
  assertKnownQueue(queueName);
  assertValidJobId(jobId);
  const redis = getRedisClient();
  let dlqRecord = null;

  if (redis) {
    const raw = await redis.get(`${DLQ_RECORD_PREFIX}${queueName}:${jobId}`);
    if (raw) {
      try {
        dlqRecord = JSON.parse(raw);
      } catch {}
    }
  }

  const queue = getQueue(queueName);
  let bullmqJob = null;
  if (queue) {
    try {
      bullmqJob = await queue.getJob(jobId);
    } catch {}
  }

  if (!dlqRecord && !bullmqJob) {
    return null;
  }

  return {
    id: String(jobId),
    queueName,
    name: bullmqJob?.name || dlqRecord?.jobName || "unknown",
    data: bullmqJob?.data || dlqRecord?.payload || {},
    failedReason: bullmqJob?.failedReason || dlqRecord?.errorMessage || null,
    stacktrace: bullmqJob?.stacktrace || (dlqRecord?.stackTrace ? [dlqRecord.stackTrace] : []),
    attemptsMade: bullmqJob?.attemptsMade || dlqRecord?.retryCount || 1,
    timestamp: bullmqJob?.timestamp || dlqRecord?.timestamp || Date.now(),
    finishedOn: bullmqJob?.finishedOn || dlqRecord?.failedAt || null,
    dlqRecord,
  };
}

/**
 * Replays a failed job by re-queuing it to its origin queue.
 *
 * @param {string} queueName
 * @param {string} jobId
 * @returns {Promise<{ success: boolean, queueName: string, jobId: string, replayedJobId: string, status: string }>}
 */
export async function replayFailedJob(queueName, jobId) {
  assertKnownQueue(queueName);
  assertValidJobId(jobId);
  const queue = getQueue(queueName);
  if (!queue) {
    throw new Error(`Queue '${queueName}' is not configured or unavailable.`);
  }

  let bullmqJob = null;
  try {
    bullmqJob = await queue.getJob(jobId);
  } catch {}

  const redis = getRedisClient();
  let dlqRecord = null;
  if (redis) {
    const raw = await redis.get(`${DLQ_RECORD_PREFIX}${queueName}:${jobId}`);
    if (raw) {
      try {
        dlqRecord = JSON.parse(raw);
      } catch {}
    }
  }

  if (!bullmqJob && !dlqRecord) {
    throw new Error(`Failed job ${jobId} not found in queue '${queueName}' or DLQ storage.`);
  }

  let replayedJobId = String(jobId);

  if (bullmqJob) {
    const isFailed = await bullmqJob.isFailed();
    if (isFailed) {
      await bullmqJob.retry();
      replayedJobId = String(bullmqJob.id);
    } else {
      // Re-add to queue. The original custom jobId is dropped: re-adding with an id that still
      // exists is a silent no-op in BullMQ, which would report a replay that never happened.
      const { jobId: _originalJobId, ...replayOpts } = bullmqJob.opts || {};
      const newJob = await queue.add(bullmqJob.name, bullmqJob.data, {
        ...replayOpts,
        attempts: 3,
        backoff: { ...JITTER_BACKOFF },
      });
      replayedJobId = String(newJob.id);
    }
  } else if (dlqRecord) {
    const newJob = await queue.add(dlqRecord.jobName || "replayedJob", dlqRecord.payload || {}, {
      attempts: 3,
      backoff: { ...JITTER_BACKOFF },
    });
    replayedJobId = String(newJob.id);
  }

  // Clean up DLQ record from Redis upon replay
  if (redis) {
    await redis.del(`${DLQ_RECORD_PREFIX}${queueName}:${jobId}`);
    await redis.zrem(DLQ_INDEX_KEY, `${queueName}:${jobId}`);
  }

  console.log(`🔄 [DLQ] Job ${jobId} replayed successfully in queue '${queueName}' (New Job ID: ${replayedJobId}).`);

  return {
    success: true,
    queueName,
    jobId: String(jobId),
    replayedJobId,
    status: "REPLAYED",
  };
}

/**
 * Permanently removes a dead job from BullMQ and DLQ storage.
 *
 * @param {string} queueName
 * @param {string} jobId
 * @returns {Promise<{ success: boolean, queueName: string, jobId: string, deleted: boolean }>}
 */
export async function purgeFailedJob(queueName, jobId) {
  assertKnownQueue(queueName);
  assertValidJobId(jobId);
  const queue = getQueue(queueName);
  if (queue) {
    try {
      const job = await queue.getJob(jobId);
      if (job) {
        await job.remove();
      }
    } catch {}
  }

  const redis = getRedisClient();
  if (redis) {
    await redis.del(`${DLQ_RECORD_PREFIX}${queueName}:${jobId}`);
    await redis.zrem(DLQ_INDEX_KEY, `${queueName}:${jobId}`);
  }

  console.log(`🗑️ [DLQ] Job ${jobId} permanently purged from queue '${queueName}'.`);

  return {
    success: true,
    queueName,
    jobId: String(jobId),
    deleted: true,
  };
}

/**
 * Returns aggregated DLQ and failure statistics across all queues.
 *
 * @returns {Promise<{ totalFailed: number, byQueue: Record<string, number>, timestamp: string }>}
 */
export async function getDLQSummary() {
  const queueNames = Object.values(QUEUE_NAMES);
  const byQueue = {};
  let totalFailed = 0;

  await Promise.all(
    queueNames.map(async (name) => {
      const q = getQueue(name);
      if (q) {
        try {
          const count = await q.getFailedCount();
          byQueue[name] = count;
          totalFailed += count;
        } catch {
          byQueue[name] = 0;
        }
      } else {
        byQueue[name] = 0;
      }
    })
  );

  return {
    totalFailed,
    byQueue,
    timestamp: new Date().toISOString(),
  };
}

export default {
  recordDeadLetterJob,
  getFailedJobs,
  getFailedJobById,
  replayFailedJob,
  purgeFailedJob,
  getDLQSummary,
};

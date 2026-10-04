import { Queue } from "bullmq";
import { createRedisClient } from "../config/redis.js";
import { QUEUE_NAMES, DEFAULT_JOB_OPTIONS } from "../config/queue.config.js";
import env from "../config/env.js";

/**
 * Map holding initialized Queue instances.
 * @type {Map<string, Queue>}
 */
const queues = new Map();

/**
 * Dedicated Redis client instances for queues to ensure clean lifecycle management.
 * @type {Map<string, import("ioredis").Redis>}
 */
const queueRedisClients = new Map();

/**
 * Initializes and registers a BullMQ Queue instance.
 *
 * @param {string} queueName - Unique queue identifier
 * @param {string} [customUrl] - Optional Redis connection URL override (useful for tests)
 * @returns {Queue|null}
 */
export function createQueue(queueName, customUrl = null) {
  const url = customUrl || env.REDIS_URL;

  if (!url) {
    console.warn(`⚠️ [QueueService] Skipping initialization of queue '${queueName}' (No REDIS_URL).`);
    return null;
  }

  // Create dedicated resilient Redis client for this queue instance
  const redisClient = createRedisClient(url);
  queueRedisClients.set(queueName, redisClient);

  const queue = new Queue(queueName, {
    connection: redisClient,
    prefix: env.BULLMQ_PREFIX || "bull",
    defaultJobOptions: DEFAULT_JOB_OPTIONS,
  });

  queues.set(queueName, queue);
  return queue;
}

/**
 * Returns an existing Queue instance by name, or creates it if not initialized.
 *
 * @param {string} queueName
 * @returns {Queue|null}
 */
export function getQueue(queueName) {
  if (!queues.has(queueName) && env.REDIS_URL) {
    return createQueue(queueName);
  }
  return queues.get(queueName) || null;
}

// Named Queue Getters
export const getSyncQueue = () => getQueue(QUEUE_NAMES.SYNC);
export const getClassifyQueue = () => getQueue(QUEUE_NAMES.CLASSIFY);
export const getActionsQueue = () => getQueue(QUEUE_NAMES.ACTIONS);
export const getUnsubscribeQueue = () => getQueue(QUEUE_NAMES.UNSUBSCRIBE);
export const getMaintenanceQueue = () => getQueue(QUEUE_NAMES.MAINTENANCE);
export const getReplyQueue = () => getQueue(QUEUE_NAMES.REPLY);

/**
 * Returns real-time job counts and health metrics for a specific queue.
 *
 * @param {string} queueName
 * @returns {Promise<{ name: string, waiting: number, active: number, completed: number, failed: number, delayed: number, paused: boolean }>}
 */
export async function getQueueMetrics(queueName) {
  const queue = getQueue(queueName);

  if (!queue) {
    return {
      name: queueName,
      status: "unconfigured",
      waiting: 0,
      active: 0,
      completed: 0,
      failed: 0,
      delayed: 0,
      paused: false,
    };
  }

  try {
    const [counts, isPaused] = await Promise.all([
      queue.getJobCounts("waiting", "active", "completed", "failed", "delayed"),
      queue.isPaused(),
    ]);

    return {
      name: queueName,
      status: "ready",
      waiting: counts.waiting || 0,
      active: counts.active || 0,
      completed: counts.completed || 0,
      failed: counts.failed || 0,
      delayed: counts.delayed || 0,
      paused: isPaused,
    };
  } catch (err) {
    console.error(`❌ [QueueService] Error fetching metrics for queue '${queueName}':`, err.message);
    return {
      name: queueName,
      status: "error",
      error: err.message,
      waiting: 0,
      active: 0,
      completed: 0,
      failed: 0,
      delayed: 0,
      paused: false,
    };
  }
}

/**
 * Returns metrics across all 5 standard queues in parallel.
 *
 * @returns {Promise<Record<string, Object>>}
 */
export async function getAllQueuesMetrics() {
  const queueNames = Object.values(QUEUE_NAMES);
  const metricsList = await Promise.all(queueNames.map((name) => getQueueMetrics(name)));

  const result = {};
  for (const metric of metricsList) {
    result[metric.name] = metric;
  }
  return result;
}

/**
 * Pauses a queue to stop workers from picking up new jobs.
 *
 * @param {string} queueName
 */
export async function pauseQueue(queueName) {
  const queue = getQueue(queueName);
  if (queue) {
    await queue.pause();
    console.log(`⏸️ [QueueService] Queue '${queueName}' paused.`);
  }
}

/**
 * Resumes a previously paused queue.
 *
 * @param {string} queueName
 */
export async function resumeQueue(queueName) {
  const queue = getQueue(queueName);
  if (queue) {
    await queue.resume();
    console.log(`▶️ [QueueService] Queue '${queueName}' resumed.`);
  }
}

/**
 * Cleans old jobs matching a status from a queue.
 *
 * @param {string} queueName
 * @param {number} [gracePeriodMs=86400000] - Age threshold in milliseconds (default 24h)
 * @param {string} [status="completed"] - Job status to clean
 */
export async function cleanQueue(queueName, gracePeriodMs = 86400000, status = "completed") {
  const queue = getQueue(queueName);
  if (queue) {
    const deletedJobIds = await queue.clean(gracePeriodMs, 1000, status);
    console.log(`🧹 [QueueService] Cleaned ${deletedJobIds.length} ${status} jobs from '${queueName}'.`);
    return deletedJobIds;
  }
  return [];
}

/**
 * Gracefully closes all initialized Queue instances and their dedicated Redis connections.
 */
export async function closeAllQueues() {
  const closePromises = [];

  for (const [name, queue] of queues.entries()) {
    closePromises.push(
      queue.close().catch((err) => console.error(`Error closing queue '${name}':`, err.message))
    );
  }

  await Promise.all(closePromises);
  queues.clear();

  const clientClosePromises = [];
  for (const [name, client] of queueRedisClients.entries()) {
    clientClosePromises.push(
      client.quit().catch(() => client.disconnect())
    );
  }

  await Promise.all(clientClosePromises);
  queueRedisClients.clear();

  console.log("🛑 [QueueService] All BullMQ queues and dedicated connections closed.");
}

export default {
  createQueue,
  getQueue,
  getSyncQueue,
  getClassifyQueue,
  getActionsQueue,
  getUnsubscribeQueue,
  getMaintenanceQueue,
  getQueueMetrics,
  getAllQueuesMetrics,
  pauseQueue,
  resumeQueue,
  cleanQueue,
  closeAllQueues,
};

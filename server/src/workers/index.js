import env from "../config/env.js";
import { createRedisClient, closeRedis } from "../config/redis.js";
import { closeAllQueues } from "../services/queue.service.js";
import { isPermanentError } from "../utils/retryStrategy.js";

/**
 * Registry of all active BullMQ Worker instances.
 * @type {Set<import("bullmq").Worker>}
 */
const registeredWorkers = new Set();

let isShuttingDown = false;
let shutdownRegistered = false;

/**
 * Registers an active Worker instance with the lifecycle manager.
 * Attaches non-crashing error and telemetry listeners.
 *
 * @param {import("bullmq").Worker} worker
 * @returns {import("bullmq").Worker}
 */
export function registerWorker(worker) {
  registeredWorkers.add(worker);

  // Error isolation: Prevent worker connection/processing errors from crashing the main process
  worker.on("error", (err) => {
    console.error(`❌ [Worker:${worker.name}] Unhandled worker error:`, err.message || err);
  });

  worker.on("failed", async (job, err) => {
    const maxAttempts = job?.opts?.attempts || 1;
    // Permanent failures (UnrecoverableError) are final on the first attempt, so they must be
    // dead-lettered immediately instead of waiting for attempts to be exhausted.
    const isPermanent = err?.name === "UnrecoverableError" || isPermanentError(err);
    const isExhausted = job && (isPermanent || job.attemptsMade >= maxAttempts);
    console.warn(
      `⚠️ [Worker:${worker.name}] Job ${job?.id} failed (Attempt ${job?.attemptsMade || 1}/${maxAttempts}${isPermanent ? ", permanent — not retried" : ""}):`,
      err.message
    );

    if (isExhausted && !isShuttingDown) {
      try {
        const { recordDeadLetterJob } = await import("../services/dlq.service.js");
        await recordDeadLetterJob(worker.name, job, err);
      } catch (recordErr) {
        if (!isShuttingDown) {
          console.error(`❌ [Worker:${worker.name}] Error recording dead-letter job:`, recordErr.message);
        }
      }
    }
  });

  return worker;
}

/**
 * Creates a BullMQ worker with a dedicated Redis connection.
 * Automatically registers the worker with the lifecycle manager.
 *
 * @param {string} queueName
 * @param {Function} processor - Job processing function
 * @param {Object} [options={}] - BullMQ worker options (concurrency, etc.)
 * @returns {Promise<import("bullmq").Worker>}
 */
export async function createWorker(queueName, processor, options = {}) {
  const { Worker, UnrecoverableError } = await import("bullmq");
  const { bullmqBackoffStrategy } = await import("../utils/retryStrategy.js");
  const redisClient = createRedisClient();

  // Permanent errors (Safety Engine DENY, 4xx, validation, revoked tokens) must never be retried.
  // BullMQ only skips retries for UnrecoverableError, so translate here — once — for every worker.
  const guardedProcessor = async (job, token) => {
    try {
      return await processor(job, token);
    } catch (err) {
      if (err?.name === "UnrecoverableError" || !isPermanentError(err)) throw err;
      const unrecoverable = new UnrecoverableError(err.message);
      unrecoverable.cause = err;
      unrecoverable.stack = err.stack || unrecoverable.stack;
      throw unrecoverable;
    }
  };

  const { settings: callerSettings, ...workerOptions } = options;

  const worker = new Worker(queueName, guardedProcessor, {
    prefix: env.BULLMQ_PREFIX || "bull",
    ...workerOptions,
    settings: {
      // BullMQ resolves non-built-in backoff types (e.g. "jitter") through this single callback.
      backoffStrategy: bullmqBackoffStrategy,
      ...callerSettings,
    },
    connection: redisClient,
  });

  // Track the dedicated redis client for clean shutdown
  worker._dedicatedRedisClient = redisClient;

  registerWorker(worker);
  return worker;
}

/**
 * Returns all currently registered active workers.
 *
 * @returns {import("bullmq").Worker[]}
 */
export function getActiveWorkers() {
  return Array.from(registeredWorkers);
}

/**
 * Gracefully shuts down all registered workers, closes queues, and closes Redis connections.
 * Allows in-flight active jobs a drain period before terminating.
 *
 * @param {string} [signal="MANUAL"] - Triggering signal (SIGTERM, SIGINT, or MANUAL)
 * @param {number} [drainTimeoutMs=10000] - Maximum time to wait for active jobs to finish
 * @returns {Promise<void>}
 */
export async function shutdownWorkers(signal = "MANUAL", drainTimeoutMs = 10000) {
  if (isShuttingDown) {
    console.warn(`⚠️ [WorkerManager] Shutdown already in progress. Ignoring duplicate trigger (${signal}).`);
    return;
  }

  isShuttingDown = true;
  console.log(`\n🛑 [WorkerManager] Initiating graceful shutdown (Signal: ${signal}, Drain Timeout: ${drainTimeoutMs}ms)...`);

  const workerList = Array.from(registeredWorkers);

  // 1. Close all workers concurrently with a bounded drain timeout
  const closeWorkersPromise = Promise.all(
    workerList.map(async (worker) => {
      try {
        console.log(`⏳ [Worker:${worker.name}] Draining in-flight jobs...`);
        await worker.close();
        if (worker._dedicatedRedisClient) {
          await worker._dedicatedRedisClient.quit().catch(() => worker._dedicatedRedisClient.disconnect());
        }
        console.log(`✅ [Worker:${worker.name}] Closed cleanly.`);
      } catch (err) {
        console.error(`❌ [Worker:${worker.name}] Error during close:`, err.message);
      }
    })
  );

  let timeoutId = null;
  const timeoutPromise = new Promise((resolve) => {
    timeoutId = setTimeout(() => {
      console.warn(`⚠️ [WorkerManager] Drain timeout (${drainTimeoutMs}ms) exceeded. Forcing worker closure.`);
      resolve();
    }, drainTimeoutMs);
  });

  await Promise.race([closeWorkersPromise, timeoutPromise]);
  clearTimeout(timeoutId);
  registeredWorkers.clear();

  // 2. Close all BullMQ queue instances and their connections
  await closeAllQueues();

  // 3. Close the shared Redis client
  await closeRedis();

  isShuttingDown = false;
  console.log("🏁 [WorkerManager] Graceful shutdown completed cleanly.");
}

/**
 * Attaches process-level SIGTERM and SIGINT listeners for graceful shutdown in production.
 */
export function setupGracefulShutdown() {
  if (shutdownRegistered) return;
  shutdownRegistered = true;

  const handleSignal = async (signal) => {
    try {
      await shutdownWorkers(signal, 10000);
      process.exit(0);
    } catch (err) {
      console.error("❌ [WorkerManager] Fatal error during graceful shutdown:", err);
      process.exit(1);
    }
  };

  process.once("SIGTERM", () => handleSignal("SIGTERM"));
  process.once("SIGINT", () => handleSignal("SIGINT"));
}

export { startSyncWorker } from "./sync.worker.js";
export { startClassifyWorker, processClassifyJob } from "./classify.worker.js";
export { startActionsWorker, processActionJob } from "./actions.worker.js";
export { startMaintenanceWorker, processMaintenanceJob } from "./maintenance.worker.js";
export { startUnsubscribeWorker, processUnsubscribeJob } from "./unsubscribe.worker.js";
export { startReplyWorker, processReplyJob } from "./reply.worker.js";

export default {
  registerWorker,
  createWorker,
  getActiveWorkers,
  shutdownWorkers,
  setupGracefulShutdown,
};
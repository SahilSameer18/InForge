import { QUEUE_NAMES } from "../config/queue.config.js";
import { createWorker } from "./index.js";
import { scanAndRenewExpiringWatches, renewWatchLease } from "../services/maintenance.service.js";

/**
 * Maintenance Worker Job Processor.
 * Coordinates proactive Gmail watch renewals and lease health checks.
 *
 * @param {import("bullmq").Job} job
 * @returns {Promise<any>}
 */
export async function processMaintenanceJob(job) {
  const { name, data } = job;
  console.log(`🔧 [MaintenanceWorker] Processing job ${job.id} (${name})...`);

  if (name === "renew-single-account" || data?.accountId) {
    const result = await renewWatchLease(data.accountId);
    await job.updateProgress(100);
    return result;
  }

  // Default: batch scan and renew all expiring accounts
  const thresholdDays = data?.thresholdDays ?? 2;
  const result = await scanAndRenewExpiringWatches(thresholdDays);
  await job.updateProgress(100);

  console.log(
    `✅ [MaintenanceWorker] Completed maintenance run: ${result.renewedCount} renewed, ${result.failedCount} failed of ${result.scanned} scanned.`
  );

  return result;
}

/**
 * Initializes and starts the dedicated BullMQ maintenance worker.
 *
 * @param {Object} [options={}] - Custom worker options
 * @returns {Promise<import("bullmq").Worker>}
 */
export async function startMaintenanceWorker(options = {}) {
  const worker = await createWorker(
    QUEUE_NAMES.MAINTENANCE,
    processMaintenanceJob,
    {
      concurrency: 1, // Single global maintenance coordinator
      ...options,
    }
  );

  console.log(`🚀 [MaintenanceWorker] Started and listening on queue '${QUEUE_NAMES.MAINTENANCE}'`);
  return worker;
}

export default {
  processMaintenanceJob,
  startMaintenanceWorker,
};

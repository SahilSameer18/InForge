import { QUEUE_NAMES } from "../config/queue.config.js";
import { createWorker } from "./index.js";
import {
  scanAndRenewExpiringWatches,
  renewWatchLease,
  clearExpiredDraftBodies,
} from "../services/maintenance.service.js";
import { aggregateAllAccountsWeeklyHealth } from "../services/analytics.service.js";
import { failStaleGeneratingDrafts } from "../services/replyRadar.service.js";

/**
 * Maintenance Worker Job Processor.
 * Coordinates proactive Gmail watch renewals, weekly health analytics, and draft body cleanup.
 *
 * @param {import("bullmq").Job} job
 * @returns {Promise<any>}
 */
export async function processMaintenanceJob(job) {
  const { name, data } = job;
  console.log(`🔧 [MaintenanceWorker] Processing job ${job.id} (${name})...`);

  // 1. Weekly analytics aggregation
  if (name === "weekly-health-analytics" || data?.type === "AGGREGATE_ALL_ACCOUNTS") {
    // weekOf undefined -> the most recent COMPLETED week (the cron fires as a new week begins).
    const result = await aggregateAllAccountsWeeklyHealth(data?.weekOf, { accountIds: data?.accountIds });
    await job.updateProgress(100);
    return result;
  }

  // 2. Draft body cleanup (Invariant 2: drafts older than 14 days)
  if (name === "clear-expired-draft-bodies" || data?.type === "CLEAR_DRAFTS") {
    const result = await clearExpiredDraftBodies(data?.olderThanDays ?? 14);
    await job.updateProgress(100);
    return result;
  }

  // 3. Single account watch lease renewal
  if (name === "renew-single-account" || data?.accountId) {
    const result = await renewWatchLease(data.accountId);
    await job.updateProgress(100);
    return result;
  }

  // 4. Default: batch scan and renew all expiring accounts + purge expired drafts
  const thresholdDays = data?.thresholdDays ?? 2;
  const result = await scanAndRenewExpiringWatches(thresholdDays);
  await clearExpiredDraftBodies(14);
  const staleDrafts = await failStaleGeneratingDrafts();
  if (staleDrafts.count > 0) {
    console.log(`🧹 [MaintenanceWorker] Marked ${staleDrafts.count} stuck draft generation(s) as FAILED (TIMEOUT).`);
  }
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

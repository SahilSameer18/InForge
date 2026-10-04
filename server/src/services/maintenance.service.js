import prisma from "../lib/prisma.js";
import env from "../config/env.js";
import { getAuthenticatedClient, handleGmailApiError } from "./gmail.service.js";
import { getMaintenanceQueue } from "./queue.service.js";
import { JITTER_BACKOFF } from "../config/queue.config.js";

/**
 * Custom watch requester hook override for test isolation.
 * @type {Function|null}
 */
let watchRequesterOverride = null;

/**
 * Sets a custom watch requester for testing environments.
 * @param {Function|null} fn
 */
export function setWatchRequesterOverride(fn = null) {
  watchRequesterOverride = fn;
}

/**
 * Proactively renews the Google Cloud Pub/Sub watch lease for a single Gmail account.
 * Gmail watch leases expire every 7 days; renewal pushes expiration forward another 7 days.
 *
 * @param {string} accountId - EmailAccount UUID
 * @returns {Promise<{ accountId: string, renewed: boolean, expiration?: Date, watchHistoryId?: string, reason?: string }>}
 */
export async function renewWatchLease(accountId) {
  if (!accountId) {
    throw new Error("renewWatchLease requires a valid accountId");
  }

  const account = await prisma.emailAccount.findUnique({
    where: { id: accountId },
    include: { user: { select: { email: true } } },
  });

  if (!account) {
    return { accountId, renewed: false, reason: "Account not found in database" };
  }

  if (account.status !== "CONNECTED") {
    return { accountId, renewed: false, reason: `Account status is ${account.status}` };
  }

  const topicName = env.PUBSUB_TOPIC;
  if (!topicName && !watchRequesterOverride) {
    console.warn(`⚠️ [Maintenance] PUBSUB_TOPIC not configured. Skipping watch renewal for account ${accountId}.`);
    return { accountId, renewed: false, reason: "PUBSUB_TOPIC not configured" };
  }

  try {
    let watchData = null;

    if (watchRequesterOverride) {
      watchData = await watchRequesterOverride(account);
    } else {
      const client = await getAuthenticatedClient(accountId);
      const response = await client.request({
        url: "https://gmail.googleapis.com/gmail/v1/users/me/watch",
        method: "POST",
        data: {
          topicName,
          labelIds: ["INBOX"],
        },
      });
      watchData = response.data;
    }

    if (!watchData || !watchData.expiration) {
      throw new Error("Invalid response from Gmail watch API: missing expiration timestamp");
    }

    const expirationDate = new Date(parseInt(watchData.expiration, 10));
    if (Number.isNaN(expirationDate.getTime())) {
      throw new Error("Invalid response from Gmail watch API: unparseable expiration timestamp");
    }

    // IMPORTANT: only the lease expiration is persisted. The historyId returned by users.watch is
    // the mailbox's CURRENT position; writing it into EmailAccount.historyId (the delta-sync cursor)
    // would skip every message that arrived since the last sync. The cursor is owned by sync.service.
    const watchHistoryId = watchData.historyId ? String(watchData.historyId) : undefined;

    await prisma.emailAccount.update({
      where: { id: accountId },
      data: { watchExpiration: expirationDate },
    });

    console.log(
      `✅ [Maintenance] Watch lease renewed for ${account.user?.email || accountId}. New expiration: ${expirationDate.toISOString()}`
    );

    return {
      accountId,
      renewed: true,
      expiration: expirationDate,
      watchHistoryId,
    };
  } catch (error) {
    console.error(`❌ [Maintenance] Failed to renew watch lease for account ${accountId}:`, error.message);
    await handleGmailApiError(error, accountId);
    return {
      accountId,
      renewed: false,
      reason: error.message,
    };
  }
}

/**
 * Scans all connected EmailAccounts and proactively renews watches for those
 * whose lease expires within `thresholdDays` (default: 2 days), or have null expiration.
 *
 * @param {number} [thresholdDays=2]
 * @param {Object} [options]
 * @param {string[]} [options.accountIds] - Restrict the scan to these accounts (used by tests so a
 *   scan never touches unrelated accounts in a shared database)
 * @returns {Promise<{ scanned: number, renewedCount: number, failedCount: number, results: Array<any> }>}
 */
export async function scanAndRenewExpiringWatches(thresholdDays = 2, { accountIds = null } = {}) {
  const cutoff = new Date(Date.now() + thresholdDays * 24 * 60 * 60 * 1000);

  // Query connected accounts expiring soon or without an active watch lease
  const accountsToRenew = await prisma.emailAccount.findMany({
    where: {
      status: "CONNECTED",
      ...(Array.isArray(accountIds) ? { id: { in: accountIds } } : {}),
      OR: [
        { watchExpiration: null },
        { watchExpiration: { lte: cutoff } },
      ],
    },
    select: {
      id: true,
      watchExpiration: true,
      user: { select: { email: true } },
    },
  });

  console.log(
    `🔍 [Maintenance] Found ${accountsToRenew.length} account(s) requiring watch lease renewal (Expiration <= ${cutoff.toISOString()}).`
  );

  const results = [];
  let renewedCount = 0;
  let failedCount = 0;

  for (const account of accountsToRenew) {
    try {
      const result = await renewWatchLease(account.id);
      results.push(result);
      if (result.renewed) {
        renewedCount++;
      } else {
        failedCount++;
      }
    } catch (err) {
      failedCount++;
      results.push({ accountId: account.id, renewed: false, reason: err.message });
    }
  }

  return {
    scanned: accountsToRenew.length,
    renewedCount,
    failedCount,
    results,
  };
}

/**
 * Registers the recurring daily maintenance job (03:00 UTC) as a BullMQ Job Scheduler.
 * upsertJobScheduler is idempotent: calling it on every boot (and from multiple instances)
 * converges on exactly one schedule instead of stacking duplicates.
 *
 * @returns {Promise<import("bullmq").Job|null>}
 */
export async function scheduleDailyMaintenanceJob() {
  const queue = getMaintenanceQueue();
  if (!queue) {
    console.warn("⚠️ [Maintenance] maintenanceQueue is unconfigured. Cannot schedule daily maintenance.");
    return null;
  }

  const job = await queue.upsertJobScheduler(
    "daily-watch-maintenance",
    { pattern: "0 3 * * *", tz: "UTC" },
    {
      name: "daily-watch-maintenance",
      data: { type: "ALL_ACCOUNTS", thresholdDays: 2 },
      opts: { removeOnComplete: true, attempts: 3, backoff: { ...JITTER_BACKOFF } },
    }
  );

  console.log("⏱️ [Maintenance] Daily watch lease maintenance scheduled (03:00 UTC).");
  return job;
}

/**
 * Enqueues an immediate maintenance scan. Called on boot because free-tier hosts sleep: a 03:00 cron
 * can be missed entirely, so every cold start re-checks leases. The hourly job id collapses
 * simultaneous boots / restarts into a single scan.
 *
 * @returns {Promise<import("bullmq").Job|null>}
 */
export async function enqueueMaintenanceScan() {
  const queue = getMaintenanceQueue();
  if (!queue) return null;

  const hourBucket = Math.floor(Date.now() / 3_600_000);
  return queue.add(
    "watch-maintenance-startup",
    { type: "ALL_ACCOUNTS", thresholdDays: 2 },
    {
      jobId: `watch-maintenance-startup-${hourBucket}`,
      removeOnComplete: true,
      attempts: 3,
      backoff: { ...JITTER_BACKOFF },
    }
  );
}

/**
 * Registers the Gmail watch for a newly connected / reconnected account right away, so real-time
 * Pub/Sub delivery starts immediately rather than at the next daily scan. Best-effort and a no-op
 * when Pub/Sub is not configured or the queue is unavailable.
 *
 * @param {string} accountId
 * @returns {Promise<import("bullmq").Job|null>}
 */
export async function enqueueWatchRegistration(accountId) {
  if (!accountId || !env.PUBSUB_TOPIC) return null;

  const queue = getMaintenanceQueue();
  if (!queue) return null;

  return queue.add(
    "renew-single-account",
    { accountId },
    {
      jobId: `watch-register-${accountId}`,
      removeOnComplete: true,
      removeOnFail: true,
      attempts: 3,
      backoff: { ...JITTER_BACKOFF },
    }
  );
}

/**
 * Registers the recurring weekly analytics job (Sunday 00:00 UTC) as a BullMQ Job Scheduler.
 * upsertJobScheduler is idempotent across restarts and instances.
 *
 * @returns {Promise<import("bullmq").Job|null>}
 */
export async function scheduleWeeklyAnalyticsJob() {
  const queue = getMaintenanceQueue();
  if (!queue) {
    console.warn("⚠️ [Maintenance] maintenanceQueue is unconfigured. Cannot schedule weekly analytics.");
    return null;
  }

  const job = await queue.upsertJobScheduler(
    "weekly-health-analytics",
    { pattern: "0 0 * * 0", tz: "UTC" },
    {
      name: "weekly-health-analytics",
      data: { type: "AGGREGATE_ALL_ACCOUNTS" },
      opts: { removeOnComplete: true, attempts: 3, backoff: { ...JITTER_BACKOFF } },
    }
  );

  console.log("⏱️ [Maintenance] Weekly inbox health analytics scheduled (Sunday 00:00 UTC).");
  return job;
}

/**
 * Purges draft bodies older than `olderThanDays` (default: 14 days) per Zero-Persistence Invariant 2.
 * Metadata (status, tone, keyPoints, timestamps, gmailDraftId) remains intact.
 *
 * @param {number} [olderThanDays=14]
 * @returns {Promise<{ clearedCount: number, cutoff: Date }>}
 */
export async function clearExpiredDraftBodies(olderThanDays = 14) {
  const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000);
  const result = await prisma.draftProposal.updateMany({
    where: {
      updatedAt: { lte: cutoff },
      body: { not: "" },
    },
    data: {
      body: "",
    },
  });

  if (result.count > 0) {
    console.log(`🧹 [Maintenance] Cleared expired draft bodies for ${result.count} draft(s) older than ${olderThanDays} days.`);
  }

  return { clearedCount: result.count, cutoff };
}

export default {
  renewWatchLease,
  scanAndRenewExpiringWatches,
  scheduleDailyMaintenanceJob,
  scheduleWeeklyAnalyticsJob,
  clearExpiredDraftBodies,
  enqueueMaintenanceScan,
  enqueueWatchRegistration,
  setWatchRequesterOverride,
};


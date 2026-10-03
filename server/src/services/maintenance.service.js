import prisma from "../lib/prisma.js";
import env from "../config/env.js";
import { getAuthenticatedClient, handleGmailApiError } from "./gmail.service.js";
import { getMaintenanceQueue } from "./queue.service.js";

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
 * @returns {Promise<{ accountId: string, renewed: boolean, expiration?: Date, historyId?: string, reason?: string }>}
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
    const newHistoryId = watchData.historyId ? String(watchData.historyId) : account.historyId;

    await prisma.emailAccount.update({
      where: { id: accountId },
      data: {
        watchExpiration: expirationDate,
        ...(newHistoryId ? { historyId: newHistoryId } : {}),
      },
    });

    console.log(
      `✅ [Maintenance] Watch lease renewed for ${account.user?.email || accountId}. New expiration: ${expirationDate.toISOString()}`
    );

    return {
      accountId,
      renewed: true,
      expiration: expirationDate,
      historyId: newHistoryId,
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
 * @returns {Promise<{ scanned: number, renewedCount: number, failedCount: number, results: Array<any> }>}
 */
export async function scanAndRenewExpiringWatches(thresholdDays = 2) {
  const cutoff = new Date(Date.now() + thresholdDays * 24 * 60 * 60 * 1000);

  // Query connected accounts expiring soon or without an active watch lease
  const accountsToRenew = await prisma.emailAccount.findMany({
    where: {
      status: "CONNECTED",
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
 * Schedules or triggers a recurring daily maintenance job in the BullMQ maintenanceQueue.
 * Runs once every 24 hours at 03:00 UTC.
 *
 * @returns {Promise<import("bullmq").Job|null>}
 */
export async function scheduleDailyMaintenanceJob() {
  const queue = getMaintenanceQueue();
  if (!queue) {
    console.warn("⚠️ [Maintenance] maintenanceQueue is unconfigured. Cannot schedule daily maintenance.");
    return null;
  }

  // BullMQ repeatable job
  const job = await queue.add(
    "daily-watch-maintenance",
    { type: "ALL_ACCOUNTS", thresholdDays: 2 },
    {
      repeat: {
        pattern: "0 3 * * *", // 03:00 UTC daily
      },
      jobId: "daily-watch-maintenance",
      removeOnComplete: true,
    }
  );

  console.log("⏱️ [Maintenance] Daily watch lease maintenance job scheduled (03:00 UTC).");
  return job;
}

export default {
  renewWatchLease,
  scanAndRenewExpiringWatches,
  scheduleDailyMaintenanceJob,
  setWatchRequesterOverride,
};

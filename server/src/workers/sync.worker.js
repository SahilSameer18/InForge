import crypto from "node:crypto";
import prisma from "../lib/prisma.js";
import { QUEUE_NAMES } from "../config/queue.config.js";
import { createWorker } from "./index.js";
import { syncMailbox } from "../services/sync.service.js";
import { enqueueClassificationForUnclassified } from "../services/classifier.service.js";
import { getRedisClient } from "../config/redis.js";

/**
 * Attempts to acquire an atomic distributed mutex lock for an email account.
 * Uses Redis `SET lockKey token NX EX ttlSeconds`.
 *
 * @param {import("ioredis").Redis} redisClient
 * @param {string} accountId
 * @param {number} [ttlSeconds=300] - 5-minute auto-expiry prevents permanent deadlocks
 * @returns {Promise<string|null>} The unique ownership token if acquired, or null if already locked
 */
export async function acquireSyncLock(redisClient, accountId, ttlSeconds = 300) {
  if (!redisClient || !accountId) {
    return null;
  }

  const lockKey = `lock:sync:account:${accountId}`;
  const token = crypto.randomUUID();

  try {
    const res = await redisClient.set(lockKey, token, "NX", "EX", ttlSeconds);
    return res === "OK" ? token : null;
  } catch (error) {
    console.error(`❌ [SyncWorker] Error acquiring lock for account ${accountId}:`, error.message);
    return null;
  }
}

/**
 * Atomically releases the distributed mutex lock only if the ownership token matches.
 * Uses an atomic Lua script to prevent deleting a lock acquired by another worker after TTL expiry.
 *
 * @param {import("ioredis").Redis} redisClient
 * @param {string} accountId
 * @param {string} token - The ownership token returned by acquireSyncLock
 * @returns {Promise<boolean>} True if the lock was owned and deleted, false otherwise
 */
export async function releaseSyncLock(redisClient, accountId, token) {
  if (!redisClient || !accountId || !token) {
    return false;
  }

  const lockKey = `lock:sync:account:${accountId}`;
  const luaScript = `
    if redis.call("get", KEYS[1]) == ARGV[1] then
      return redis.call("del", KEYS[1])
    else
      return 0
    end
  `;

  try {
    const deleted = await redisClient.eval(luaScript, 1, lockKey, token);
    return deleted === 1;
  } catch (error) {
    console.error(`❌ [SyncWorker] Error releasing lock for account ${accountId}:`, error.message);
    return false;
  }
}

/**
 * Processor for the BullMQ sync queue.
 *
 * @param {import("bullmq").Job} job
 * @param {import("ioredis").Redis} [injectedRedisClient] - Optional override for testing
 * @returns {Promise<{ success: boolean, skipped?: boolean, reason?: string, syncedCount?: number, historyId?: string }>}
 */
export async function processSyncJob(job, injectedRedisClient = null) {
  const { accountId, syncType = "MANUAL" } = job.data || {};

  if (!accountId) {
    throw new Error("processSyncJob: Job payload missing required 'accountId'.");
  }

  const redisClient = injectedRedisClient || getRedisClient();

  // 1. Acquire distributed mutex lock for this account
  let lockToken = null;
  if (redisClient) {
    lockToken = await acquireSyncLock(redisClient, accountId);

    // If lock could not be acquired, another worker is actively syncing this account
    if (!lockToken) {
      console.log(`[SyncWorker] Account ${accountId} is already syncing. Coalescing duplicate job ${job.id}.`);
      return {
        success: true,
        skipped: true,
        reason: "Synchronization already in progress for this account (lock active).",
      };
    }
  }

  try {
    await job.updateProgress?.(10);

    // 2. Validate account exists before attempting sync to prevent retrying ghost/deleted accounts
    const account = await prisma.emailAccount.findUnique({
      where: { id: accountId },
      select: { id: true, status: true },
    });

    if (!account) {
      console.warn(`[SyncWorker] Account ${accountId} does not exist in database. Discarding unrecoverable job ${job.id}.`);
      return {
        success: false,
        discarded: true,
        reason: `EmailAccount ${accountId} does not exist.`,
      };
    }

    if (account.status === "DISCONNECTED") {
      console.warn(`[SyncWorker] Account ${accountId} is DISCONNECTED. Discarding sync job ${job.id}.`);
      return {
        success: false,
        discarded: true,
        reason: `EmailAccount ${accountId} is DISCONNECTED.`,
      };
    }

    console.log(`[SyncWorker] Processing ${syncType} sync for account ${accountId} (Job ID: ${job.id})...`);
    const result = await syncMailbox(accountId);

    // Connect sync -> classify: anything stored without a classification is queued for
    // classification. Non-fatal: if enqueueing fails the next sync selects the same emails again.
    if (result?.success && !result.skipped) {
      try {
        const classifyResult = await enqueueClassificationForUnclassified(accountId);
        if (classifyResult.count > 0) {
          console.log(
            `[SyncWorker] Queued ${classifyResult.count} email(s) for classification in ${classifyResult.batches} batch(es) (${classifyResult.status}).`
          );
        }
      } catch (classifyErr) {
        console.error(`[SyncWorker] Could not enqueue classification for account ${accountId}:`, classifyErr.message);
      }
    }

    await job.updateProgress?.(100);
    return result;
  } finally {
    // 2. Safely release the distributed lock
    if (redisClient && lockToken) {
      await releaseSyncLock(redisClient, accountId, lockToken);
    }
  }
}

/**
 * Instantiates and starts the BullMQ sync queue worker.
 *
 * @param {Object} [options={}]
 * @returns {Promise<import("bullmq").Worker>}
 */
export async function startSyncWorker(options = {}) {
  const worker = await createWorker(
    QUEUE_NAMES.SYNC,
    (job) => processSyncJob(job),
    {
      concurrency: 5,
      ...options,
    }
  );

  console.log(`⚡ [SyncWorker] Worker started for queue '${QUEUE_NAMES.SYNC}' (Concurrency: 5).`);
  return worker;
}

export default {
  acquireSyncLock,
  releaseSyncLock,
  processSyncJob,
  startSyncWorker,
};
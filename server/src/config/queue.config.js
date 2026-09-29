import env from "./env.js";
import { calculateRetryDelay } from "./redis.js";

/**
 * Queue Name Constants
 * Single source of truth for all BullMQ queue identifiers.
 */
export const QUEUE_NAMES = {
  SYNC: "sync",                 // Mailbox initial & incremental delta synchronization
  CLASSIFY: "classify",         // Tier-2 Gemini AI classification for UNCATEGORIZED emails
  ACTIONS: "actions",           // Approved Gmail label mutations (ARCHIVE, LABEL, MARK_READ)
  UNSUBSCRIBE: "unsubscribe",   // RFC 2369 newsletter unsubscription execution
  MAINTENANCE: "maintenance",   // Gmail 5-day watch lease renewal & stale lock cleanup
};

/**
 * Default Job Options
 * Protects Redis memory from unbounded bloat on free-tier instances (Upstash 256MB).
 */
export const DEFAULT_JOB_OPTIONS = {
  // Retain completed jobs for 24 hours or up to 1,000 records for UI metrics & debugging
  removeOnComplete: {
    age: 86400, // 24 hours in seconds
    count: 1000,
  },
  // Retain failed jobs for 7 days or up to 5,000 records for Dead-Letter Queue (DLQ) auditing
  removeOnFail: {
    age: 604800, // 7 days in seconds
    count: 5000,
  },
};

/**
 * Returns standard connection options for BullMQ queues and workers.
 * BullMQ uses this configuration to manage dedicated command and blocking
 * connection sockets, and cleanly closes them when worker.close() or queue.close() is called.
 *
 * @param {string} [customUrl] - Optional Redis connection URL override (useful for tests)
 * @returns {Object|null} Connection options object for BullMQ
 */
export function getQueueConnectionOptions(customUrl = null) {
  const url = customUrl || env.REDIS_URL;

  if (!url) {
    return null;
  }

  const isTls = url.startsWith("rediss://");

  const options = {
    // BullMQ requires maxRetriesPerRequest: null
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    retryStrategy: (times) => calculateRetryDelay(times),
    keepAlive: 10000,
    connectTimeout: 10000,
  };

  if (isTls) {
    options.tls = {
      rejectUnauthorized: false,
    };
  }

  return {
    ...options,
    // ioredis accepts connection string URL or host/port
    connectionString: url,
  };
}

export default {
  QUEUE_NAMES,
  DEFAULT_JOB_OPTIONS,
  getQueueConnectionOptions,
};


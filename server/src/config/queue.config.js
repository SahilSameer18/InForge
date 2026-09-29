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

export default {
  QUEUE_NAMES,
  DEFAULT_JOB_OPTIONS,
};

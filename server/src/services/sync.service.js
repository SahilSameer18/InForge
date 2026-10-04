import prisma from "../lib/prisma.js";
import {
  getAuthenticatedClient,
  fetchMessageBatch,
  listMessages,
  listHistory,
  shouldIngestMessage,
} from "./gmail.service.js";
import { classifyEmail, enqueueClassificationForUnclassified } from "./classifier.service.js";
import { getSyncQueue } from "./queue.service.js";
import { JITTER_BACKOFF } from "../config/queue.config.js";

const GMAIL_BASE_URL = "https://gmail.googleapis.com/gmail/v1/users/me";
const MAX_INITIAL_SYNC_MESSAGES = 250;
const DB_UPSERT_CHUNK_SIZE = 25;

/**
 * Fetches the current authoritative historyId and profile state from Gmail.
 *
 * @param {import("google-auth-library").OAuth2Client} client
 * @returns {Promise<{ emailAddress: string, historyId: string, messagesTotal: number }>}
 */
async function getMailboxProfile(client) {
  const response = await client.request({
    url: `${GMAIL_BASE_URL}/profile`,
  });
  return response.data;
}

/**
 * Persists normalized email records idempotently in bounded chunks.
 * Executes Tier-1 deterministic classification before database upsert.
 *
 * @param {string} accountId
 * @param {Array<any>} messages - Normalized messages from fetchMessageBatch
 */
export async function upsertEmailRecords(accountId, rawMessages) {
  // Drafts, sent mail, spam and trash are not inbound mail to triage (and a draft InForge itself saved
  // must never come back as a new "email that needs a reply").
  const messages = (rawMessages || []).filter((msg) => shouldIngestMessage(msg.labels));
  if (messages.length === 0) return 0;

  let upsertedCount = 0;

  for (let i = 0; i < messages.length; i += DB_UPSERT_CHUNK_SIZE) {
    const chunk = messages.slice(i, i + DB_UPSERT_CHUNK_SIZE);

    await prisma.$transaction(
      chunk.map((msg) => {
        const classification = classifyEmail(msg);

        return prisma.emailRecord.upsert({
          where: { id: msg.id },
          create: {
            id: msg.id,
            accountId,
            threadId: msg.threadId,
            sender: msg.sender,
            senderDomain: msg.senderDomain,
            subject: msg.subject,
            snippet: msg.snippet,
            receivedAt: msg.receivedAt,
            labels: msg.labels,
            hasUnsubscribe: msg.hasUnsubscribe,
            category: classification.category,
            isProtected: classification.isProtected,
            protectedCategory: classification.protectedCategory,
          },
          update: {
            labels: msg.labels,
            snippet: msg.snippet,
          },
        });
      })
    );

    upsertedCount += chunk.length;
  }

  return upsertedCount;
}

/**
 * Executes initial mailbox backfill (up to MAX_INITIAL_SYNC_MESSAGES).
 *
 * @param {import("@prisma/client").EmailAccount} account
 * @param {import("google-auth-library").OAuth2Client} client
 * @returns {Promise<{ syncedCount: number, historyId: string, isInitial: boolean }>}
 */
async function runInitialSync(account, client) {
  console.log(`[Sync Engine] Starting initial backfill for account ${account.id}...`);

  const collectedMessageIds = [];
  let pageToken = null;

  // 1. Paginate message list up to MAX_INITIAL_SYNC_MESSAGES
  while (collectedMessageIds.length < MAX_INITIAL_SYNC_MESSAGES) {
    const remaining = MAX_INITIAL_SYNC_MESSAGES - collectedMessageIds.length;
    const fetchLimit = Math.min(100, remaining);

    const listResult = await listMessages(client, {
      maxResults: fetchLimit,
      pageToken,
      accountId: account.id,
    });

    if (listResult.messages && listResult.messages.length > 0) {
      for (const m of listResult.messages) {
        if (!collectedMessageIds.includes(m.id)) {
          collectedMessageIds.push(m.id);
        }
      }
    }

    pageToken = listResult.nextPageToken;
    if (!pageToken || listResult.messages.length === 0) {
      break;
    }
  }

  console.log(`[Sync Engine] Found ${collectedMessageIds.length} messages to ingest.`);

  // 2. Fetch metadata for all collected messages in bounded batches
  const normalizedMessages = await fetchMessageBatch(
    client,
    collectedMessageIds,
    account.id,
    25
  );

  // 3. Persist messages idempotently to Neon PostgreSQL
  const upsertedCount = await upsertEmailRecords(account.id, normalizedMessages);

  // 4. Retrieve current authoritative mailbox historyId
  const profile = await getMailboxProfile(client);
  const currentHistoryId = profile.historyId || null;

  // 5. Update database state
  await prisma.$transaction([
    prisma.emailAccount.update({
      where: { id: account.id },
      data: {
        historyId: currentHistoryId,
        lastSyncedAt: new Date(),
      },
    }),
    prisma.syncState.upsert({
      where: { accountId: account.id },
      create: {
        accountId: account.id,
        lastHistoryId: currentHistoryId,
        lastRunAt: new Date(),
        lastStatus: "IDLE",
      },
      update: {
        lastHistoryId: currentHistoryId,
        lastRunAt: new Date(),
        lastStatus: "IDLE",
      },
    }),
  ]);

  console.log(
    `[Sync Engine] Initial backfill complete. Ingested ${upsertedCount} emails. Cursor historyId: ${currentHistoryId}`
  );

  return {
    syncedCount: upsertedCount,
    historyId: currentHistoryId,
    isInitial: true,
  };
}

/**
 * Reduces a list of Gmail history records into the changes InForge must apply. Pure (no I/O).
 *
 * IMPORTANT: in a `labelsAdded` / `labelsRemoved` history item, `item.labelIds` is only the DELTA
 * (the labels that were just added or removed). The message's complete label set lives in
 * `item.message.labelIds`. Persisting the delta would replace a message's labels with just the changed
 * ones (e.g. `["UNREAD"]`), silently dropping INBOX and corrupting undo snapshots.
 *
 * Records are processed in order, so the last event for a message wins. Messages that arrive in the
 * same batch are excluded from label updates because fetching them gives their current state.
 *
 * @param {Array<Object>} history - Gmail history records, oldest first
 * @returns {{ newArrivalIds: string[], labelUpdates: Map<string, string[]>, deletedIds: string[] }}
 */
export function collectHistoryChanges(history = []) {
  const arrivals = new Set();
  const deleted = new Set();
  const labelUpdates = new Map();

  for (const record of history) {
    for (const item of record.messagesAdded || []) {
      const id = item.message?.id;
      if (id) {
        arrivals.add(id);
        deleted.delete(id);
      }
    }

    for (const item of [...(record.labelsAdded || []), ...(record.labelsRemoved || [])]) {
      const id = item.message?.id;
      const fullLabelSet = item.message?.labelIds;
      if (id && Array.isArray(fullLabelSet)) {
        labelUpdates.set(id, fullLabelSet);
      }
    }

    for (const item of record.messagesDeleted || []) {
      const id = item.message?.id;
      if (id) {
        deleted.add(id);
        arrivals.delete(id);
        labelUpdates.delete(id);
      }
    }
  }

  for (const id of arrivals) labelUpdates.delete(id);
  for (const id of deleted) labelUpdates.delete(id);

  return { newArrivalIds: [...arrivals], labelUpdates, deletedIds: [...deleted] };
}

/**
 * Executes incremental delta sync using Gmail's historyId cursor.
 * Falls back to full reconciliation if historyId is expired (>30 days).
 *
 * @param {import("@prisma/client").EmailAccount} account
 * @param {import("google-auth-library").OAuth2Client} client
 * @param {string} startHistoryId
 * @returns {Promise<{ syncedCount: number, historyId: string, isInitial: boolean }>}
 */
async function runIncrementalSync(account, client, startHistoryId) {
  console.log(
    `[Sync Engine] Starting incremental sync for account ${account.id} from historyId ${startHistoryId}...`
  );

  // Gmail's history.list is itself paginated — a single page (maxResults: 200)
  // is not guaranteed to cover all pending events. Follow nextPageToken until
  // exhausted before processing or advancing the cursor, so a busy/inactive
  // mailbox never silently drops events past the first page.
  const history = [];
  let nextHistoryId = null;
  let pageToken = null;

  try {
    do {
      const historyData = await listHistory(client, {
        startHistoryId,
        maxResults: 200,
        pageToken,
        accountId: account.id,
      });

      history.push(...(historyData.history || []));
      nextHistoryId = historyData.historyId || nextHistoryId;
      pageToken = historyData.nextPageToken || null;
    } while (pageToken);
  } catch (error) {
    const errorMsg = String(error?.message || "");
    const isHistoryExpired =
      error?.code === 404 ||
      error?.status === 404 ||
      errorMsg.includes("historyId") ||
      errorMsg.includes("invalid") ||
      errorMsg.includes("not found");

    if (isHistoryExpired) {
      console.warn(
        `[Sync Engine] History ID ${startHistoryId} expired or invalid. Performing clean reconciliation backfill.`
      );
      return runInitialSync(account, client);
    }
    throw error;
  }

  const { newArrivalIds, labelUpdates, deletedIds } = collectHistoryChanges(history);

  // Fetch and upsert new arrivals
  let syncedCount = 0;
  if (newArrivalIds.length > 0) {
    console.log(`[Sync Engine] Ingesting ${newArrivalIds.length} new delta messages...`);
    const newMessages = await fetchMessageBatch(client, newArrivalIds, account.id, 25);
    syncedCount = await upsertEmailRecords(account.id, newMessages);
  }

  // Messages deleted in Gmail disappear from InForge too (cascades classification/proposals/threads)
  if (deletedIds.length > 0) {
    await prisma.emailRecord.deleteMany({ where: { id: { in: deletedIds }, accountId: account.id } });
  }

  // Apply label updates to existing emails. Each value is the message's COMPLETE label set.
  // A message that just became a draft/spam/trash (or sent-only) leaves the mailbox view.
  if (labelUpdates.size > 0) {
    const removals = [];
    const updates = [];
    for (const [msgId, labels] of labelUpdates.entries()) {
      if (!shouldIngestMessage(labels)) {
        removals.push(msgId);
      } else {
        updates.push(
          prisma.emailRecord.updateMany({
            where: { id: msgId, accountId: account.id },
            data: { labels },
          })
        );
      }
    }
    if (removals.length > 0) {
      updates.push(prisma.emailRecord.deleteMany({ where: { id: { in: removals }, accountId: account.id } }));
    }
    await Promise.all(updates);
  }

  const resolvedHistoryId = nextHistoryId || startHistoryId;

  // Advance stored historyId cursor
  await prisma.$transaction([
    prisma.emailAccount.update({
      where: { id: account.id },
      data: {
        historyId: resolvedHistoryId,
        lastSyncedAt: new Date(),
      },
    }),
    prisma.syncState.update({
      where: { accountId: account.id },
      data: {
        lastHistoryId: resolvedHistoryId,
        lastRunAt: new Date(),
        lastStatus: "IDLE",
      },
    }),
  ]);

  console.log(
    `[Sync Engine] Incremental sync complete. Ingested ${syncedCount} new emails. Updated cursor: ${resolvedHistoryId}`
  );

  return {
    syncedCount,
    historyId: resolvedHistoryId,
    isInitial: false,
  };
}

/**
 * Main Sync Coordinator
 * Handles concurrency locking, account retrieval, and dispatches initial or incremental sync.
 *
 * @param {string} accountId - EmailAccount UUID
 * @returns {Promise<{ success: boolean, syncedCount?: number, historyId?: string, isInitial?: boolean, skipped?: boolean, reason?: string }>}
 */
export async function syncMailbox(accountId) {
  if (!accountId || typeof accountId !== "string") {
    throw new Error("syncMailbox: accountId is required.");
  }

  // 1. Ensure a SyncState row exists
  let syncState = await prisma.syncState.findUnique({
    where: { accountId },
  });

  if (!syncState) {
    syncState = await prisma.syncState.create({
      data: {
        accountId,
        lastStatus: "IDLE",
      },
    });
  }

  // 2. Concurrency Lock: Check if already SYNCING (with 5-minute stale lock timeout)
  const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);

  const lockAcquired = await prisma.syncState.updateMany({
    where: {
      accountId,
      OR: [
        { lastStatus: { not: "SYNCING" } },
        { lastRunAt: { lt: fiveMinutesAgo } },
      ],
    },
    data: {
      lastStatus: "SYNCING",
      lastRunAt: new Date(),
    },
  });

  if (lockAcquired.count === 0) {
    return {
      success: true,
      skipped: true,
      reason: "Synchronization is already in progress for this account.",
    };
  }

  try {
    // 3. Retrieve authenticated client and account record
    const account = await prisma.emailAccount.findUnique({
      where: { id: accountId },
    });

    if (!account) {
      throw new Error(`EmailAccount ${accountId} does not exist.`);
    }

    if (account.status === "DISCONNECTED") {
      throw new Error(`EmailAccount ${accountId} is DISCONNECTED. Cannot synchronize.`);
    }

    const client = await getAuthenticatedClient(accountId);

    // 4. Dispatch Initial vs Incremental sync
    const startHistoryId = account.historyId || syncState.lastHistoryId;

    let result;
    if (!startHistoryId) {
      result = await runInitialSync(account, client);
    } else {
      result = await runIncrementalSync(account, client, startHistoryId);
    }

    return {
      success: true,
      ...result,
    };
  } catch (error) {
    console.error(`[Sync Engine] Error syncing account ${accountId}:`, error);

    // Reset lock on error
    await prisma.syncState.update({
      where: { accountId },
      data: {
        lastStatus: "ERROR",
        lastRunAt: new Date(),
      },
    }).catch(() => {});

    throw error;
  }
}

/**
 * Enqueues a mailbox synchronization job into the BullMQ sync queue.
 * Returns immediately with job metadata for HTTP 202 Accepted fast responses.
 *
 * @param {Object} params
 * @param {string} params.accountId - EmailAccount UUID
 * @param {string} [params.userId] - Authenticated User UUID
 * @param {string} [params.syncType="MANUAL"] - Synchronization trigger type (MANUAL, DELTA, INITIAL, PUBSUB)
 * @param {string|number} [params.historyId] - Optional Google historyId cursor hint
 * @param {number} [params.priority] - Optional BullMQ priority (lower number = higher priority)
 * @returns {Promise<{ accountId: string, jobId?: string, status: string, isFallback?: boolean }>}
 */
export async function enqueueSyncJob({
  accountId,
  userId = null,
  syncType = "MANUAL",
  historyId = null,
  priority = undefined,
}) {
  if (!accountId || typeof accountId !== "string") {
    throw new Error("enqueueSyncJob: accountId is required.");
  }

  const syncQueue = getSyncQueue();

  if (!syncQueue) {
    console.warn(`⚠️ [SyncService] syncQueue unavailable. Falling back to synchronous execution.`);
    const result = await syncMailbox(accountId);

    // Without a queue there is no classify worker either, so classification is skipped (enqueue
    // reports UNAVAILABLE); it is queued automatically on the first sync once Redis is back.
    if (result?.success && !result.skipped) {
      await enqueueClassificationForUnclassified(accountId).catch((err) =>
        console.error(`[SyncService] Could not enqueue classification for account ${accountId}:`, err.message)
      );
    }

    return {
      accountId,
      status: "COMPLETED",
      isFallback: true,
      ...result,
    };
  }

  const jobOptions = {
    attempts: 3,
    backoff: { ...JITTER_BACKOFF, delay: 2000 },
  };

  if (typeof priority === "number") {
    jobOptions.priority = priority;
  }

  const job = await syncQueue.add(
    "syncMailbox",
    { accountId, userId, syncType, historyId: historyId ? String(historyId) : null },
    jobOptions
  );

  return {
    accountId,
    jobId: String(job.id),
    status: "ENQUEUED",
  };
}

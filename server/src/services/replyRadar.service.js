import prisma from "../lib/prisma.js";
import logger from "../utils/logger.js";
import { getRedisClient } from "../config/redis.js";
import { getReplyQueue } from "./queue.service.js";
import { JITTER_BACKOFF } from "../config/queue.config.js";
import {
  getAuthenticatedClient,
  fetchThreadMetadata,
  createGmailDraft,
  updateGmailDraft,
} from "./gmail.service.js";
import { buildGmailDraftRaw, parseSingleEmailAddress, formatMessageIdHeader } from "../utils/mime.js";

/**
 * ReplyRadar Service - Detection Engine & Draft Management (Phase 4.2)
 *
 * Implements:
 * 1. Two-stage candidate detection (coarse DB filter + deterministic urgency + lazy Gmail thread check)
 * 2. Transient drafting queue integration with an atomic daily cap
 * 3. Saving to native Gmail Drafts via drafts.create / drafts.update (Rule 7 draft-only)
 * 4. Zero-Persistence Invariant: bodies cleared upon save/dismiss
 */

export const DEFAULT_DAILY_DRAFT_CAP = 20;

/** Maximum minutes a draft may stay GENERATING before it is declared FAILED (so the UI never spins forever). */
export const STALE_GENERATION_MINUTES = 10;

const THREAD_RECHECK_MS = 10 * 60 * 1000;

/** Mail older than this is not a live "needs a reply" candidate (override with REPLY_CANDIDATE_MAX_AGE_DAYS). */
const DEFAULT_CANDIDATE_MAX_AGE_DAYS = 30;

/** Oldest inbound date still considered a live reply candidate. Shared with the analytics summary. */
export function replyCandidateCutoff() {
  return new Date(Date.now() - candidateMaxAgeMs());
}

function candidateMaxAgeMs() {
  const days = Number(process.env.REPLY_CANDIDATE_MAX_AGE_DAYS);
  return (Number.isFinite(days) && days > 0 ? days : DEFAULT_CANDIDATE_MAX_AGE_DAYS) * 24 * 60 * 60 * 1000;
}
const LAZY_CHECK_LIMIT = 10;
const LAZY_CHECK_CONCURRENCY = 3;
const IN_FLIGHT_JOB_STATES = ["waiting", "active", "delayed", "prioritized", "waiting-children"];

export const URGENCY_REGEX = {
  CRITICAL: /\b(urgent|asap|emergency|immediately|action required|critical|time sensitive|time-sensitive)\b/i,
  TODAY: /\b(today|by end of day|eod|tonight|within 24 hours|within 24h)\b/i,
  THIS_WEEK: /\b(by tomorrow|tomorrow|by friday|this week|deadline|calendar|schedule|meeting|call|sync)\b/i,
};

export const REPLY_URGENCIES = ["CRITICAL", "TODAY", "THIS_WEEK", "FLEXIBLE"];

const URGENCY_WEIGHT = {
  CRITICAL: 1,
  TODAY: 2,
  THIS_WEEK: 3,
  FLEXIBLE: 4,
};

/**
 * Runs `fn` over `items` with at most `limit` in flight, preserving result order.
 *
 * @template T, R
 * @param {T[]} items
 * @param {number} limit
 * @param {(item: T, index: number) => Promise<R>} fn
 * @returns {Promise<R[]>}
 */
async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;

  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index], index);
    }
  });

  await Promise.all(workers);
  return results;
}

/**
 * Computes deterministic urgency level from email subject and snippet.
 * Listing never depends on Gemini availability.
 *
 * @param {string} [subject=""]
 * @param {string} [snippet=""]
 * @returns {"CRITICAL" | "TODAY" | "THIS_WEEK" | "FLEXIBLE"}
 */
export function computeDeterministicUrgency(subject = "", snippet = "") {
  const combined = `${subject || ""} ${snippet || ""}`;
  if (URGENCY_REGEX.CRITICAL.test(combined)) return "CRITICAL";
  if (URGENCY_REGEX.TODAY.test(combined)) return "TODAY";
  if (URGENCY_REGEX.THIS_WEEK.test(combined)) return "THIS_WEEK";
  return "FLEXIBLE";
}

function dailyCapKey(accountId) {
  return `draft:cap:${accountId}:${new Date().toISOString().slice(0, 10)}`;
}

function resolveDailyCap() {
  return Number(process.env.DRAFT_DAILY_CAP) || DEFAULT_DAILY_DRAFT_CAP;
}

/**
 * Reads the Redis daily draft counter for an account (informational; use reserveDailyDraftSlot to enforce).
 *
 * @param {string} accountId
 * @returns {Promise<{ allowed: boolean, current: number, cap: number }>}
 */
export async function checkDailyDraftCap(accountId) {
  const redis = getRedisClient();
  const cap = resolveDailyCap();

  if (!redis) {
    return { allowed: true, current: 0, cap };
  }

  try {
    const raw = await redis.get(dailyCapKey(accountId));
    const current = Number(raw) || 0;
    return {
      allowed: current < cap,
      current,
      cap,
    };
  } catch (err) {
    logger.warn(`[ReplyRadar] Failed to check Redis daily draft cap: ${err.message}`);
    return { allowed: true, current: 0, cap };
  }
}

/**
 * Atomically increments the daily draft counter in Redis.
 *
 * @param {string} accountId
 * @returns {Promise<number>}
 */
export async function incrementDailyDraftCap(accountId) {
  const redis = getRedisClient();
  if (!redis) return 1;

  const key = dailyCapKey(accountId);

  try {
    const count = await redis.incr(key);
    if (count === 1) {
      await redis.expire(key, 2 * 86400); // generous TTL; the key embeds the UTC date
    }
    return count;
  } catch (err) {
    logger.warn(`[ReplyRadar] Failed to increment daily draft counter: ${err.message}`);
    return 1;
  }
}

/**
 * Atomically reserves one draft-generation slot for today. Reserving with INCR *before* queueing
 * (rather than check-then-increment later) means concurrent requests can never overshoot the cap.
 * Fails open if Redis is unavailable (the cap is a cost guard, not a security boundary).
 *
 * @param {string} accountId
 * @returns {Promise<{ allowed: boolean, current: number, cap: number }>}
 */
export async function reserveDailyDraftSlot(accountId) {
  const redis = getRedisClient();
  const cap = resolveDailyCap();
  if (!redis) return { allowed: true, current: 0, cap };

  try {
    const count = await incrementDailyDraftCap(accountId);
    if (count > cap) {
      await redis.decr(dailyCapKey(accountId)).catch(() => {});
      return { allowed: false, current: count - 1, cap };
    }
    return { allowed: true, current: count, cap };
  } catch (err) {
    logger.warn(`[ReplyRadar] Failed to reserve daily draft slot: ${err.message}`);
    return { allowed: true, current: 0, cap };
  }
}

/**
 * Returns a previously reserved slot (used when queueing fails after a reservation).
 *
 * @param {string} accountId
 * @returns {Promise<void>}
 */
export async function releaseDailyDraftSlot(accountId) {
  const redis = getRedisClient();
  if (!redis) return;
  try {
    const remaining = await redis.decr(dailyCapKey(accountId));
    if (remaining < 0) await redis.set(dailyCapKey(accountId), 0, "EX", 2 * 86400);
  } catch (err) {
    logger.warn(`[ReplyRadar] Failed to release daily draft slot: ${err.message}`);
  }
}

/**
 * Upserts a ReplyThread record for an account and thread. Only the fields that are explicitly
 * supplied are updated on an existing row, so a plain refresh can never silently reset `state`
 * (e.g. resurrect a DISMISSED thread) or `urgency`.
 *
 * @param {Object} params
 * @param {string} params.accountId
 * @param {string} params.threadId
 * @param {string} params.latestEmailId
 * @param {"CRITICAL" | "TODAY" | "THIS_WEEK" | "FLEXIBLE"} [params.urgency]
 * @param {"NEEDS_REPLY" | "ANSWERED" | "DISMISSED"} [params.state]
 * @param {Date} params.lastInboundAt
 * @param {Date | null} [params.answeredAt]
 * @param {Date | null} [params.checkedAt]
 * @returns {Promise<import("@prisma/client").ReplyThread>}
 */
export async function upsertReplyThread({
  accountId,
  threadId,
  latestEmailId,
  urgency,
  state,
  lastInboundAt,
  answeredAt,
  checkedAt,
}) {
  const args = {
    where: {
      accountId_threadId: {
        accountId,
        threadId,
      },
    },
    create: {
      accountId,
      threadId,
      latestEmailId,
      urgency: urgency ?? "FLEXIBLE",
      state: state ?? "NEEDS_REPLY",
      lastInboundAt: new Date(lastInboundAt),
      answeredAt: answeredAt ? new Date(answeredAt) : null,
      checkedAt: checkedAt ? new Date(checkedAt) : null,
    },
    update: {
      latestEmailId,
      ...(urgency ? { urgency } : {}),
      ...(state ? { state } : {}),
      lastInboundAt: new Date(lastInboundAt),
      ...(answeredAt !== undefined ? { answeredAt: answeredAt ? new Date(answeredAt) : null } : {}),
      ...(checkedAt !== undefined ? { checkedAt: checkedAt ? new Date(checkedAt) : null } : {}),
    },
    include: {
      draft: true,
    },
  };

  try {
    return await prisma.replyThread.upsert(args);
  } catch (err) {
    // Two concurrent first-time requests (e.g. a double-click on Generate) both try to create the row;
    // the loser gets a unique-constraint error. The row exists now, so the retry takes the update path.
    if (err?.code !== "P2002") throw err;
    return await prisma.replyThread.upsert(args);
  }
}

/**
 * Retrieves a single ReplyThread with its associated DraftProposal.
 *
 * @param {string} accountId
 * @param {string} threadId
 * @returns {Promise<import("@prisma/client").ReplyThread | null>}
 */
export async function getReplyThread(accountId, threadId) {
  return await prisma.replyThread.findUnique({
    where: {
      accountId_threadId: {
        accountId,
        threadId,
      },
    },
    include: {
      draft: true,
    },
  });
}

/**
 * Lists ReplyThread records for an account, filtered by state.
 *
 * @param {string} accountId
 * @param {Object} [options]
 * @param {"NEEDS_REPLY" | "ANSWERED" | "DISMISSED"} [options.state="NEEDS_REPLY"]
 * @param {number} [options.limit=50]
 * @param {number} [options.offset=0]
 * @returns {Promise<import("@prisma/client").ReplyThread[]>}
 */
export async function listReplyThreads(accountId, { state = "NEEDS_REPLY", limit = 50, offset = 0 } = {}) {
  return await prisma.replyThread.findMany({
    where: {
      accountId,
      state,
    },
    include: {
      draft: true,
    },
    orderBy: [
      { lastInboundAt: "desc" },
    ],
    take: limit,
    skip: offset,
  });
}

/**
 * Updates the state and optional answered timestamp of a ReplyThread.
 *
 * @param {string} accountId
 * @param {string} threadId
 * @param {"NEEDS_REPLY" | "ANSWERED" | "DISMISSED"} state
 * @param {Date | null} [answeredAt=null]
 * @returns {Promise<import("@prisma/client").ReplyThread>}
 */
export async function updateReplyThreadState(accountId, threadId, state, answeredAt = null) {
  return await prisma.replyThread.update({
    where: {
      accountId_threadId: {
        accountId,
        threadId,
      },
    },
    data: {
      state,
      answeredAt: answeredAt ? new Date(answeredAt) : null,
      checkedAt: new Date(),
    },
    include: {
      draft: true,
    },
  });
}

/**
 * Upserts a DraftProposal for a ReplyThread (enforcing strictly ONE draft per thread).
 * If a draft already exists, updates it in-place.
 *
 * @param {string} replyThreadId
 * @param {Object} draftData
 * @param {"PROFESSIONAL" | "CASUAL" | "FORMAL" | "DIRECT"} [draftData.tone="PROFESSIONAL"]
 * @param {string} [draftData.subject=""]
 * @param {string} [draftData.body=""]
 * @param {string[]} [draftData.keyPoints=[]]
 * @param {number} [draftData.confidence=0]
 * @param {"GENERATING" | "GENERATED" | "FAILED" | "SAVED_TO_GMAIL" | "DISMISSED"} [draftData.status="GENERATING"]
 * @param {string | null} [draftData.failureCode=null]
 * @param {string | null} [draftData.gmailDraftId=null]
 * @returns {Promise<import("@prisma/client").DraftProposal>}
 */
export async function upsertDraftProposal(replyThreadId, draftData = {}) {
  const {
    tone = "PROFESSIONAL",
    subject = "",
    body = "",
    keyPoints = [],
    confidence = 0,
    status = "GENERATING",
    failureCode = null,
    gmailDraftId = null,
  } = draftData;

  return await prisma.draftProposal.upsert({
    where: {
      replyThreadId,
    },
    create: {
      replyThreadId,
      tone,
      subject,
      body,
      keyPoints,
      confidence,
      status,
      failureCode,
      gmailDraftId,
    },
    update: {
      tone,
      subject,
      body,
      keyPoints,
      confidence,
      status,
      failureCode,
      // Keep the link to an existing Gmail draft unless a new id is supplied, so saving again
      // updates that draft instead of creating a duplicate.
      ...(gmailDraftId ? { gmailDraftId } : {}),
    },
  });
}

/**
 * Clears the body content of a DraftProposal to enforce the Zero-Persistence Invariant
 * when a draft is pushed to Gmail or dismissed.
 *
 * @param {string} replyThreadId
 * @returns {Promise<import("@prisma/client").DraftProposal>}
 */
export async function clearDraftProposalBody(replyThreadId) {
  return await prisma.draftProposal.update({
    where: {
      replyThreadId,
    },
    data: {
      body: "",
    },
  });
}

/**
 * Marks drafts that have been GENERATING for too long as FAILED (TIMEOUT), so a crashed worker or a
 * lost job can never leave the UI polling forever. Safe to call often; it is a single indexed UPDATE
 * (index: DraftProposal(status, updatedAt)).
 *
 * @param {Object} [options]
 * @param {string|null} [options.accountId] - Restrict to one account (request path); null = all (maintenance)
 * @param {number} [options.olderThanMinutes=STALE_GENERATION_MINUTES]
 * @returns {Promise<{ count: number }>}
 */
export async function failStaleGeneratingDrafts({ accountId = null, olderThanMinutes = STALE_GENERATION_MINUTES } = {}) {
  const cutoff = new Date(Date.now() - olderThanMinutes * 60 * 1000);
  return await prisma.draftProposal.updateMany({
    where: {
      status: "GENERATING",
      updatedAt: { lte: cutoff },
      ...(accountId ? { replyThread: { accountId } } : {}),
    },
    data: {
      status: "FAILED",
      failureCode: "TIMEOUT",
    },
  });
}

/**
 * Dismisses a ReplyThread and purges any stored draft body text.
 *
 * @param {string} accountId
 * @param {string} threadId
 * @returns {Promise<import("@prisma/client").ReplyThread>}
 */
export async function dismissReplyThread(accountId, threadId) {
  return await prisma.$transaction(async (tx) => {
    const thread = await tx.replyThread.update({
      where: {
        accountId_threadId: {
          accountId,
          threadId,
        },
      },
      data: {
        state: "DISMISSED",
        checkedAt: new Date(),
      },
    });

    await tx.draftProposal.updateMany({
      where: {
        replyThreadId: thread.id,
      },
      data: {
        status: "DISMISSED",
        body: "",
      },
    });

    return thread;
  });
}

/**
 * True when a Gmail thread message was sent by the mailbox owner. Uses Gmail's own SENT label first
 * (it also covers send-as aliases) and falls back to exact address equality.
 *
 * @param {{ labelIds?: string[], senderDetails?: { sender?: string }, from?: string }} message
 * @param {string} ownerEmail - lower-cased account email
 * @returns {boolean}
 */
export function isMessageSentByOwner(message, ownerEmail) {
  if (Array.isArray(message?.labelIds) && message.labelIds.includes("SENT")) return true;

  const sender = String(message?.senderDetails?.sender || message?.from || "").toLowerCase().trim();
  if (!ownerEmail || !sender) return false;
  return sender === ownerEmail || sender.includes(`<${ownerEmail}>`);
}

/**
 * Performs a lazy Gmail thread state inspection (METADATA only) to verify if the user
 * has already answered the thread from Gmail.
 *
 * Re-checked at most once every 10 minutes per thread.
 *
 * @param {Object} account - EmailAccount record with user relation
 * @param {import("@prisma/client").ReplyThread} thread - ReplyThread record
 * @param {Object} [clientOverride=null] - Optional mocked Gmail OAuth client
 * @returns {Promise<import("@prisma/client").ReplyThread>}
 */
export async function lazyCheckThreadState(account, thread, clientOverride = null) {
  if (thread.checkedAt && thread.checkedAt.getTime() > Date.now() - THREAD_RECHECK_MS) {
    return thread;
  }

  try {
    const client = clientOverride || (await getAuthenticatedClient(account.id));
    const threadMeta = await fetchThreadMetadata(client, thread.threadId, account.id);

    const messages = threadMeta?.messages || [];
    if (messages.length === 0) {
      return await prisma.replyThread.update({
        where: { id: thread.id },
        data: { checkedAt: new Date() },
        include: {
          draft: true,
          latestEmail: {
            select: {
              id: true,
              subject: true,
              sender: true,
              snippet: true,
              receivedAt: true,
            },
          },
        },
      });
    }

    const latestMsg = messages[messages.length - 1];
    const ownerEmail = (account.user?.email || "").toLowerCase().trim();

    if (isMessageSentByOwner(latestMsg, ownerEmail)) {
      return await prisma.replyThread.update({
        where: { id: thread.id },
        data: {
          state: "ANSWERED",
          answeredAt: latestMsg.date || new Date(),
          checkedAt: new Date(),
        },
        include: {
          draft: true,
          latestEmail: {
            select: {
              id: true,
              subject: true,
              sender: true,
              snippet: true,
              receivedAt: true,
            },
          },
        },
      });
    }

    return await prisma.replyThread.update({
      where: { id: thread.id },
      data: { checkedAt: new Date() },
      include: {
        draft: true,
        latestEmail: {
          select: {
            id: true,
            subject: true,
            sender: true,
            snippet: true,
            receivedAt: true,
          },
        },
      },
    });
  } catch (err) {
    logger.warn(`[ReplyRadar] Lazy thread check failed for thread ${thread.threadId}: ${err.message}`);
    return thread;
  }
}

/**
 * Synchronizes coarse candidates from EmailClassification into ReplyThread records,
 * runs lazy thread state checks, and returns threads needing reply.
 *
 * - New candidate threads are created in one batched insert.
 * - An existing thread whose newest inbound email is newer than what we stored is refreshed
 *   (`latestEmailId`, `lastInboundAt`, urgency) and REOPENED if it was ANSWERED or DISMISSED, so a
 *   new message in an old thread resurfaces.
 *
 * @param {string} accountId
 * @param {Object} [options]
 * @param {string} [options.urgency] - Optional urgency filter
 * @param {number} [options.limit=50]
 * @param {number} [options.offset=0]
 * @param {Object} [options.clientOverride=null]
 * @returns {Promise<{ threads: Array<import("@prisma/client").ReplyThread>, total: number }>}
 */
export async function listReplyCandidates(
  accountId,
  { urgency = null, limit = 50, offset = 0, clientOverride = null } = {}
) {
  const account = await prisma.emailAccount.findUnique({
    where: { id: accountId },
    include: { user: true },
  });

  if (!account) {
    throw new Error(`EmailAccount ${accountId} not found.`);
  }

  // 1. Stage 1: Candidate filter (cheap, DB-only)
  // Inbound emails marked requiresReply = true that are still in the INBOX
  const candidateEmails = await prisma.emailRecord.findMany({
    where: {
      accountId,
      labels: { has: "INBOX" },
      receivedAt: { gte: new Date(Date.now() - candidateMaxAgeMs()) },
      classification: {
        requiresReply: true,
      },
    },
    orderBy: { receivedAt: "desc" },
    take: 200,
  });

  // Newest inbound email per thread
  const threadMap = new Map();
  for (const email of candidateEmails) {
    if (!threadMap.has(email.threadId)) {
      threadMap.set(email.threadId, email);
    }
  }

  if (threadMap.size > 0) {
    // One query for all existing threads (no N+1)
    const existingThreads = await prisma.replyThread.findMany({
      where: { accountId, threadId: { in: [...threadMap.keys()] } },
      select: { id: true, threadId: true, state: true, lastInboundAt: true, latestEmailId: true },
    });
    const existingByThreadId = new Map(existingThreads.map((t) => [t.threadId, t]));

    const toCreate = [];
    const toRefresh = [];

    for (const [threadId, email] of threadMap.entries()) {
      const existing = existingByThreadId.get(threadId);
      const urgencyForEmail = computeDeterministicUrgency(email.subject, email.snippet);

      if (!existing) {
        toCreate.push({
          accountId,
          threadId,
          latestEmailId: email.id,
          urgency: urgencyForEmail,
          state: "NEEDS_REPLY",
          lastInboundAt: email.receivedAt,
        });
      } else if (email.receivedAt.getTime() > existing.lastInboundAt.getTime() && email.id !== existing.latestEmailId) {
        toRefresh.push({ existing, email, urgencyForEmail });
      }
    }

    if (toCreate.length > 0) {
      // skipDuplicates makes concurrent page loads race-safe on the (accountId, threadId) unique key
      await prisma.replyThread.createMany({ data: toCreate, skipDuplicates: true });
    }

    for (const { existing, email, urgencyForEmail } of toRefresh) {
      const reopen = existing.state === "ANSWERED" || existing.state === "DISMISSED";
      await prisma.replyThread.update({
        where: { id: existing.id },
        data: {
          latestEmailId: email.id,
          lastInboundAt: email.receivedAt,
          urgency: urgencyForEmail,
          ...(reopen ? { state: "NEEDS_REPLY", answeredAt: null, checkedAt: null } : {}),
        },
      });
    }
  }

  // 2. Threads still needing a reply
  const rawThreads = await prisma.replyThread.findMany({
    where: {
      accountId,
      state: "NEEDS_REPLY",
      lastInboundAt: { gte: new Date(Date.now() - candidateMaxAgeMs()) },
      ...(urgency ? { urgency } : {}),
    },
    include: {
      draft: true,
      latestEmail: {
        select: {
          id: true,
          subject: true,
          sender: true,
          snippet: true,
          receivedAt: true,
        },
      },
    },
    orderBy: { lastInboundAt: "desc" },
    take: 100,
  });

  // 3. Stage 2: lazy Gmail state check on the newest candidates only (quota + latency bound),
  // with bounded concurrency instead of one slow call after another.
  const needsCheck = rawThreads
    .slice(0, LAZY_CHECK_LIMIT)
    .filter((t) => !t.checkedAt || Date.now() - t.checkedAt.getTime() > THREAD_RECHECK_MS);

  const checkedById = new Map();
  await mapWithConcurrency(needsCheck, LAZY_CHECK_CONCURRENCY, async (thread) => {
    checkedById.set(thread.id, await lazyCheckThreadState(account, thread, clientOverride));
  });

  const checkedThreads = [];
  for (const thread of rawThreads) {
    const resolved = checkedById.get(thread.id) ?? thread;
    if (resolved.state === "NEEDS_REPLY") checkedThreads.push(resolved);
  }

  // Sort deterministically: urgency precedence (CRITICAL > TODAY > THIS_WEEK > FLEXIBLE) then recency
  checkedThreads.sort((a, b) => {
    const weightA = URGENCY_WEIGHT[a.urgency] || 4;
    const weightB = URGENCY_WEIGHT[b.urgency] || 4;
    if (weightA !== weightB) return weightA - weightB;
    return new Date(b.lastInboundAt).getTime() - new Date(a.lastInboundAt).getTime();
  });

  const paginated = checkedThreads.slice(offset, offset + limit);

  return {
    threads: paginated,
    total: checkedThreads.length,
  };
}

/**
 * Enqueues a draft generation job to the BullMQ reply queue.
 *
 * - If a job for this thread is already waiting/active, the request collapses into it (no duplicate).
 * - If an old job with the same deterministic id is completed/failed it is removed first. BullMQ
 *   silently ignores add() for an id that still exists (completed jobs are retained 24h, failed 7d),
 *   which previously made "regenerate" a no-op that left the draft stuck in GENERATING.
 * - The daily cap is reserved atomically before queueing and refunded if queueing fails.
 *
 * @param {Object} params
 * @param {string} params.accountId
 * @param {string} params.threadId
 * @param {"PROFESSIONAL" | "CASUAL" | "FORMAL" | "DIRECT"} [params.tone="PROFESSIONAL"]
 * @param {string} params.userId
 * @returns {Promise<{ status: string, threadId: string, replyThreadId: string, alreadyInFlight?: boolean }>}
 */
export async function enqueueReplyDraftGeneration({ accountId, threadId, tone = "PROFESSIONAL", userId }) {
  // Ensure ReplyThread exists
  let thread = await getReplyThread(accountId, threadId);
  if (!thread) {
    const latestEmail = await prisma.emailRecord.findFirst({
      where: { accountId, threadId },
      orderBy: { receivedAt: "desc" },
    });

    if (!latestEmail) {
      const error = new Error(`Thread ${threadId} not found for this account.`);
      error.statusCode = 404;
      throw error;
    }

    thread = await upsertReplyThread({
      accountId,
      threadId,
      latestEmailId: latestEmail.id,
      urgency: computeDeterministicUrgency(latestEmail.subject, latestEmail.snippet),
      state: "NEEDS_REPLY",
      lastInboundAt: latestEmail.receivedAt,
    });
  }

  const queue = getReplyQueue();
  const deterministicJobId = `draft-${accountId}-${threadId}`;

  // Collapse into a job that is already in flight; free the id if the old job is finished.
  if (queue) {
    const existingJob = await queue.getJob(deterministicJobId);
    if (existingJob) {
      const jobState = await existingJob.getState();
      if (IN_FLIGHT_JOB_STATES.includes(jobState)) {
        return { status: "GENERATING", threadId, replyThreadId: thread.id, alreadyInFlight: true };
      }
      await existingJob.remove().catch((err) =>
        logger.warn(`[ReplyRadar] Could not remove finished draft job ${deterministicJobId}: ${err.message}`)
      );
    }
  }

  // Atomically reserve today's draft budget (429 when exhausted)
  const reservation = await reserveDailyDraftSlot(accountId);
  if (!reservation.allowed) {
    const error = new Error(`Daily draft generation limit of ${reservation.cap} drafts reached for this account.`);
    error.statusCode = 429;
    throw error;
  }

  try {
    await upsertDraftProposal(thread.id, {
      tone,
      status: "GENERATING",
      failureCode: null,
    });

    if (!queue) {
      logger.warn(`[ReplyRadar] replyQueue unavailable. Processing draft synchronously.`);
      const { processReplyJob } = await import("../workers/reply.worker.js");
      await processReplyJob({
        id: deterministicJobId,
        data: { accountId, threadId, tone, userId },
        opts: { attempts: 1 },
      });
      const finished = await prisma.draftProposal.findUnique({ where: { replyThreadId: thread.id } });
      return { status: finished?.status ?? "GENERATED", threadId, replyThreadId: thread.id };
    }

    await queue.add(
      "generate-reply-draft",
      { accountId, threadId, tone, userId },
      {
        jobId: deterministicJobId,
        attempts: 3,
        backoff: { ...JITTER_BACKOFF },
      }
    );
  } catch (err) {
    await releaseDailyDraftSlot(accountId);
    throw err;
  }

  return { status: "GENERATING", threadId, replyThreadId: thread.id };
}

/**
 * Pushes a reply draft to native Gmail Drafts folder using users.drafts.create (or users.drafts.update
 * when this thread already has a Gmail draft, so saving twice never creates a duplicate).
 * Immediately clears stored draft body text in database to maintain Zero-Persistence Invariant.
 *
 * Threading headers use the real RFC 5322 Message-ID of the newest inbound message, fetched from
 * Gmail metadata at save time (never bodies). The recipient is a single valid Reply-To if present,
 * otherwise the sender.
 *
 * CRITICAL RULE 7 INVARIANT:
 * AI-generated replies are never sent automatically. Under no circumstances may this function
 * call users.messages.send or users.drafts.send.
 *
 * @param {Object} params
 * @param {string} params.accountId
 * @param {string} params.threadId
 * @param {string} params.userId
 * @param {string} [params.userEditedSubject]
 * @param {string} [params.userEditedBody]
 * @param {Object} [params.clientOverride=null]
 * @returns {Promise<{ status: string, gmailDraftId: string, replyThreadId: string, updatedExisting: boolean }>}
 */
export async function saveDraftToGmail({
  accountId,
  threadId,
  userId,
  userEditedSubject = null,
  userEditedBody = null,
  clientOverride = null,
}) {
  const thread = await prisma.replyThread.findUnique({
    where: { accountId_threadId: { accountId, threadId } },
    include: {
      account: { include: { user: true } },
      draft: true,
    },
  });

  if (!thread || thread.account.userId !== userId) {
    const error = new Error(`ReplyThread ${threadId} not found.`);
    error.statusCode = 404;
    throw error;
  }

  const draft = thread.draft;
  const draftBody = userEditedBody ?? draft?.body;
  const draftSubject = userEditedSubject ?? draft?.subject;

  if (!draftBody || typeof draftBody !== "string" || !draftBody.trim()) {
    const error = new Error("Draft body cannot be empty.");
    error.statusCode = 400;
    throw error;
  }
  if (draftBody.length > 5000) {
    const error = new Error("Draft body exceeds the 5,000 character limit.");
    error.statusCode = 400;
    throw error;
  }
  if (draftSubject && String(draftSubject).length > 200) {
    const error = new Error("Draft subject exceeds the 200 character limit.");
    error.statusCode = 400;
    throw error;
  }

  // Fetch the latest inbound email record to identify the fallback recipient
  const latestEmail = await prisma.emailRecord.findUnique({
    where: { id: thread.latestEmailId },
  });

  if (!latestEmail) {
    const error = new Error(`Reference email ${thread.latestEmailId} not found.`);
    error.statusCode = 404;
    throw error;
  }

  const client = clientOverride || (await getAuthenticatedClient(accountId));
  const ownerEmail = (thread.account.user?.email || "").toLowerCase().trim();

  // Threading + recipient from Gmail metadata of the newest INBOUND message (no bodies).
  // If Gmail cannot be reached the draft is still created: Gmail threads it by threadId.
  let inReplyTo = null;
  let references = null;
  let replyToAddress = null;
  try {
    const meta = await fetchThreadMetadata(client, thread.threadId, accountId);
    const inbound = [...(meta?.messages || [])].reverse().find((m) => !isMessageSentByOwner(m, ownerEmail));
    if (inbound) {
      inReplyTo = formatMessageIdHeader(inbound.messageIdHeader);
      references = [inbound.references, inbound.messageIdHeader].filter(Boolean).join(" ");
      if (inbound.replyTo) {
        try {
          replyToAddress = parseSingleEmailAddress(inbound.replyTo);
        } catch {
          replyToAddress = null; // multiple/invalid Reply-To -> fall back to the sender
        }
      }
    }
  } catch (metaErr) {
    logger.warn(`[ReplyRadar] Thread metadata unavailable for ${thread.threadId}; saving without threading headers: ${metaErr.message}`);
  }

  const recipient = replyToAddress || parseSingleEmailAddress(latestEmail.sender);

  // Build injection-safe RFC 5322 MIME for Gmail Draft
  const rawMime = buildGmailDraftRaw({
    to: recipient,
    subject: draftSubject || `Re: ${latestEmail.subject}`,
    body: draftBody,
    inReplyTo,
    references,
    from: thread.account.user?.email || null,
  });

  // Update the existing Gmail draft when there is one; otherwise create. Never send.
  let gmailDraft = null;
  let updatedExisting = false;

  if (draft?.gmailDraftId) {
    try {
      gmailDraft = await updateGmailDraft(
        client,
        { draftId: draft.gmailDraftId, threadId: thread.threadId, rawMime },
        accountId
      );
      updatedExisting = true;
    } catch (updateErr) {
      const code = updateErr?.code || updateErr?.status || updateErr?.response?.status;
      if (Number(code) !== 404) throw updateErr;
      logger.warn(`[ReplyRadar] Gmail draft ${draft.gmailDraftId} no longer exists; creating a new one.`);
    }
  }

  if (!gmailDraft) {
    gmailDraft = await createGmailDraft(client, {
      threadId: thread.threadId,
      rawMime,
    }, accountId);
  }

  // CRITICAL ZERO-PERSISTENCE RULE: Purge stored draft body immediately
  await prisma.draftProposal.upsert({
    where: { replyThreadId: thread.id },
    create: {
      replyThreadId: thread.id,
      subject: draftSubject || "",
      status: "SAVED_TO_GMAIL",
      gmailDraftId: gmailDraft.id,
      body: "",
    },
    update: {
      status: "SAVED_TO_GMAIL",
      gmailDraftId: gmailDraft.id,
      body: "", // Cleared!
    },
  });

  return {
    status: "SAVED_TO_GMAIL",
    gmailDraftId: gmailDraft.id,
    replyThreadId: thread.id,
    updatedExisting,
  };
}

export default {
  computeDeterministicUrgency,
  checkDailyDraftCap,
  incrementDailyDraftCap,
  reserveDailyDraftSlot,
  releaseDailyDraftSlot,
  upsertReplyThread,
  getReplyThread,
  listReplyThreads,
  updateReplyThreadState,
  upsertDraftProposal,
  clearDraftProposalBody,
  failStaleGeneratingDrafts,
  dismissReplyThread,
  isMessageSentByOwner,
  lazyCheckThreadState,
  listReplyCandidates,
  enqueueReplyDraftGeneration,
  saveDraftToGmail,
};

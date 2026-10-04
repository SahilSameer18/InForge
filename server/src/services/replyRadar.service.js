import prisma from "../lib/prisma.js";
import logger from "../utils/logger.js";
import { getRedisClient } from "../config/redis.js";
import { getReplyQueue } from "./queue.service.js";
import { JITTER_BACKOFF } from "../config/queue.config.js";
import {
  getAuthenticatedClient,
  fetchThreadMetadata,
  createGmailDraft,
} from "./gmail.service.js";
import { buildGmailDraftRaw, parseSingleEmailAddress } from "../utils/mime.js";

/**
 * ReplyRadar Service - Detection Engine & Draft Management (Phase 4.2)
 *
 * Implements:
 * 1. Two-stage candidate detection (coarse DB filter + deterministic urgency + lazy Gmail thread check)
 * 2. Transient drafting queue integration with daily cap guard
 * 3. Saving to native Gmail Drafts via drafts.create (Rule 7 draft-only)
 * 4. Zero-Persistence Invariant: bodies cleared upon save/dismiss
 */

export const DEFAULT_DAILY_DRAFT_CAP = 20;

export const URGENCY_REGEX = {
  CRITICAL: /\b(urgent|asap|emergency|immediately|action required|critical|time sensitive|time-sensitive)\b/i,
  TODAY: /\b(today|by end of day|eod|tonight|within 24 hours|within 24h)\b/i,
  THIS_WEEK: /\b(by tomorrow|tomorrow|by friday|this week|deadline|calendar|schedule|meeting|call|sync)\b/i,
};

const URGENCY_WEIGHT = {
  CRITICAL: 1,
  TODAY: 2,
  THIS_WEEK: 3,
  FLEXIBLE: 4,
};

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

/**
 * Checks Redis daily draft counter for an account.
 *
 * @param {string} accountId
 * @returns {Promise<{ allowed: boolean, current: number, cap: number }>}
 */
export async function checkDailyDraftCap(accountId) {
  const redis = getRedisClient();
  const cap = Number(process.env.DRAFT_DAILY_CAP) || DEFAULT_DAILY_DRAFT_CAP;

  if (!redis) {
    return { allowed: true, current: 0, cap };
  }

  const todayUtc = new Date().toISOString().slice(0, 10);
  const key = `draft:cap:${accountId}:${todayUtc}`;

  try {
    const raw = await redis.get(key);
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
 * Atomically increments the daily draft generation counter in Redis.
 *
 * @param {string} accountId
 * @returns {Promise<number>}
 */
export async function incrementDailyDraftCap(accountId) {
  const redis = getRedisClient();
  if (!redis) return 1;

  const todayUtc = new Date().toISOString().slice(0, 10);
  const key = `draft:cap:${accountId}:${todayUtc}`;

  try {
    const count = await redis.incr(key);
    if (count === 1) {
      await redis.expire(key, 86400); // 24 hours TTL
    }
    return count;
  } catch (err) {
    logger.warn(`[ReplyRadar] Failed to increment daily draft counter: ${err.message}`);
    return 1;
  }
}

/**
 * Upserts a ReplyThread record for an account and thread.
 *
 * @param {Object} params
 * @param {string} params.accountId
 * @param {string} params.threadId
 * @param {string} params.latestEmailId
 * @param {"CRITICAL" | "TODAY" | "THIS_WEEK" | "FLEXIBLE"} [params.urgency="FLEXIBLE"]
 * @param {"NEEDS_REPLY" | "ANSWERED" | "DISMISSED"} [params.state="NEEDS_REPLY"]
 * @param {Date} params.lastInboundAt
 * @param {Date} [params.answeredAt]
 * @param {Date} [params.checkedAt]
 * @returns {Promise<import("@prisma/client").ReplyThread>}
 */
export async function upsertReplyThread({
  accountId,
  threadId,
  latestEmailId,
  urgency = "FLEXIBLE",
  state = "NEEDS_REPLY",
  lastInboundAt,
  answeredAt = null,
  checkedAt = null,
}) {
  return await prisma.replyThread.upsert({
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
      urgency,
      state,
      lastInboundAt: new Date(lastInboundAt),
      answeredAt: answeredAt ? new Date(answeredAt) : null,
      checkedAt: checkedAt ? new Date(checkedAt) : null,
    },
    update: {
      latestEmailId,
      urgency,
      state,
      lastInboundAt: new Date(lastInboundAt),
      ...(answeredAt !== undefined ? { answeredAt: answeredAt ? new Date(answeredAt) : null } : {}),
      ...(checkedAt !== undefined ? { checkedAt: checkedAt ? new Date(checkedAt) : null } : {}),
    },
    include: {
      draft: true,
    },
  });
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
      gmailDraftId,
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
  const tenMinutesAgo = Date.now() - 10 * 60 * 1000;
  if (thread.checkedAt && thread.checkedAt.getTime() > tenMinutesAgo) {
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
        include: { draft: true },
      });
    }

    const latestMsg = messages[messages.length - 1];
    const userEmail = (account.user?.email || "").toLowerCase().trim();
    const latestSenderEmail = (latestMsg.senderDetails?.senderDomain
      ? `${latestMsg.senderDetails.sender}`
      : latestMsg.from
    ).toLowerCase();

    // Check if the most recent message in the thread was sent by the mailbox owner
    const isSentByOwner = userEmail && latestSenderEmail.includes(userEmail);

    if (isSentByOwner) {
      return await prisma.replyThread.update({
        where: { id: thread.id },
        data: {
          state: "ANSWERED",
          answeredAt: latestMsg.date || new Date(),
          checkedAt: new Date(),
        },
        include: { draft: true },
      });
    }

    return await prisma.replyThread.update({
      where: { id: thread.id },
      data: { checkedAt: new Date() },
      include: { draft: true },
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
  // Find inbound emails marked with requiresReply = true that have 'INBOX' label
  const candidateEmails = await prisma.emailRecord.findMany({
    where: {
      accountId,
      labels: { has: "INBOX" },
      classification: {
        requiresReply: true,
      },
    },
    orderBy: { receivedAt: "desc" },
    take: 200,
  });

  // Group candidate emails by threadId to find newest inbound email per thread
  const threadMap = new Map();
  for (const email of candidateEmails) {
    if (!threadMap.has(email.threadId)) {
      threadMap.set(email.threadId, email);
    }
  }

  // Synchronize candidate threads into ReplyThread table
  for (const [threadId, email] of threadMap.entries()) {
    const existing = await prisma.replyThread.findUnique({
      where: { accountId_threadId: { accountId, threadId } },
    });

    if (!existing) {
      const initialUrgency = computeDeterministicUrgency(email.subject, email.snippet);
      await upsertReplyThread({
        accountId,
        threadId,
        latestEmailId: email.id,
        urgency: initialUrgency,
        state: "NEEDS_REPLY",
        lastInboundAt: email.receivedAt,
      });
    }
  }

  // 2. Fetch candidate threads with state = NEEDS_REPLY
  const whereClause = {
    accountId,
    state: "NEEDS_REPLY",
    ...(urgency ? { urgency } : {}),
  };

  const rawThreads = await prisma.replyThread.findMany({
    where: whereClause,
    include: { draft: true },
    orderBy: { lastInboundAt: "desc" },
    take: 100,
  });

  // 3. Stage 2: Lazy thread state check on candidates (top 15 to conserve API quota)
  const checkedThreads = [];
  for (let i = 0; i < rawThreads.length; i++) {
    const thread = rawThreads[i];
    if (i < 15 && (!thread.checkedAt || Date.now() - thread.checkedAt.getTime() > 10 * 60 * 1000)) {
      const updated = await lazyCheckThreadState(account, thread, clientOverride);
      if (updated.state === "NEEDS_REPLY") {
        checkedThreads.push(updated);
      }
    } else {
      checkedThreads.push(thread);
    }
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
 * Enqueues a draft generation job to the BullMQ reply queue with deterministic job id.
 *
 * @param {Object} params
 * @param {string} params.accountId
 * @param {string} params.threadId
 * @param {"PROFESSIONAL" | "CASUAL" | "FORMAL" | "DIRECT"} [params.tone="PROFESSIONAL"]
 * @param {string} params.userId
 * @returns {Promise<{ status: string, threadId: string, replyThreadId: string }>}
 */
export async function enqueueReplyDraftGeneration({ accountId, threadId, tone = "PROFESSIONAL", userId }) {
  // Check daily draft cap
  const capCheck = await checkDailyDraftCap(accountId);
  if (!capCheck.allowed) {
    const error = new Error(`Daily draft generation limit of ${capCheck.cap} drafts reached for this account.`);
    error.statusCode = 429;
    throw error;
  }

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

  // Mark draft as GENERATING in DB
  await upsertDraftProposal(thread.id, {
    tone,
    status: "GENERATING",
    failureCode: null,
  });

  const queue = getReplyQueue();
  const deterministicJobId = `draft-${accountId}-${threadId}`;

  if (!queue) {
    logger.warn(`[ReplyRadar] replyQueue unavailable. Processing draft synchronously.`);
    const { processReplyJob } = await import("../workers/reply.worker.js");
    await processReplyJob({
      id: deterministicJobId,
      data: { accountId, threadId, tone, userId },
      opts: { attempts: 1 },
    });
    return { status: "GENERATED", threadId, replyThreadId: thread.id };
  }

  // Enqueue job with deduplication on deterministicJobId
  await queue.add(
    "generate-reply-draft",
    { accountId, threadId, tone, userId },
    {
      jobId: deterministicJobId,
      attempts: 3,
      backoff: JITTER_BACKOFF,
    }
  );

  return { status: "GENERATING", threadId, replyThreadId: thread.id };
}

/**
 * Pushes a reply draft to native Gmail Drafts folder using users.drafts.create.
 * Immediately clears stored draft body text in database to maintain Zero-Persistence Invariant.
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
 * @returns {Promise<{ status: string, gmailDraftId: string, replyThreadId: string }>}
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

  // Fetch the latest inbound email record to identify recipient and Message-ID for threading
  const latestEmail = await prisma.emailRecord.findUnique({
    where: { id: thread.latestEmailId },
  });

  if (!latestEmail) {
    const error = new Error(`Reference email ${thread.latestEmailId} not found.`);
    error.statusCode = 404;
    throw error;
  }

  const client = clientOverride || (await getAuthenticatedClient(accountId));

  // Determine recipient from sender (or Reply-To header if available)
  const recipient = parseSingleEmailAddress(latestEmail.sender);

  // Build injection-safe RFC 5322 MIME for Gmail Draft
  const rawMime = buildGmailDraftRaw({
    to: recipient,
    subject: draftSubject || `Re: ${latestEmail.subject}`,
    body: draftBody,
    inReplyTo: latestEmail.id,
    references: latestEmail.id,
    from: thread.account.user?.email || null,
  });

  // Call Gmail API users.drafts.create (NEVER users.messages.send or drafts.send)
  const gmailDraft = await createGmailDraft(client, {
    threadId: thread.threadId,
    rawMime,
  }, accountId);

  // CRITICAL ZERO-PERSISTENCE RULE: Purge stored draft body immediately
  await prisma.draftProposal.update({
    where: { replyThreadId: thread.id },
    data: {
      status: "SAVED_TO_GMAIL",
      gmailDraftId: gmailDraft.id,
      body: "", // Cleared!
    },
  });

  return {
    status: "SAVED_TO_GMAIL",
    gmailDraftId: gmailDraft.id,
    replyThreadId: thread.id,
  };
}

export default {
  computeDeterministicUrgency,
  checkDailyDraftCap,
  incrementDailyDraftCap,
  upsertReplyThread,
  getReplyThread,
  listReplyThreads,
  updateReplyThreadState,
  upsertDraftProposal,
  clearDraftProposalBody,
  dismissReplyThread,
  lazyCheckThreadState,
  listReplyCandidates,
  enqueueReplyDraftGeneration,
  saveDraftToGmail,
};

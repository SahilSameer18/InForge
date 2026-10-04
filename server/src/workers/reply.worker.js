import prisma from "../lib/prisma.js";
import logger from "../utils/logger.js";
import { QUEUE_NAMES } from "../config/queue.config.js";
import { createWorker } from "./index.js";
import { getAuthenticatedClient, fetchMessageBody } from "../services/gmail.service.js";
import { generateReplyDraftWithAI } from "../services/gemini.service.js";
import {
  getReplyThread,
  upsertDraftProposal,
} from "../services/replyRadar.service.js";

/**
 * BullMQ Reply Worker (Phase 4.2)
 *
 * Consumes 'reply' queue jobs to generate context-aware email reply drafts with Gemini.
 *
 * CRITICAL INVARIANTS:
 * 1. The Draft-Only Invariant (Rule 7): Zero auto-sending. Generates drafts only.
 * 2. The Zero-Persistence Invariant: Inbound email bodies are fetched transiently from Gmail,
 *    trimmed (<= 4,000 chars), passed to Gemini in memory, and DISCARDED. Never written to
 *    PostgreSQL, queue payloads, or logs.
 */

/**
 * AI failure codes that are worth retrying (provider overloaded / network). Everything else
 * (invalid output, missing configuration) is permanent: retrying cannot change the outcome.
 */
const TRANSIENT_AI_FAILURE_CODES = new Set(["MODELS_EXHAUSTED", "AI_GENERATION_EXCEPTION"]);

let mockDraftGeneratorOverride = null;
let mockBodyFetcherOverride = null;

export function setMockDraftGeneratorOverride(fn = null) {
  mockDraftGeneratorOverride = fn;
}

export function setMockBodyFetcherOverride(fn = null) {
  mockBodyFetcherOverride = fn;
}

/**
 * Strips HTML tags to extract raw plain text from email body payloads.
 *
 * @param {string} raw
 * @returns {string}
 */
function stripHtmlTags(raw) {
  if (!raw || typeof raw !== "string") return "";
  return raw
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * BullMQ job processor for reply draft generation.
 *
 * @param {import("bullmq").Job} job
 * @returns {Promise<Object>}
 */
export async function processReplyJob(job) {
  const { accountId, threadId, tone = "PROFESSIONAL", userId } = job.data || {};

  if (!accountId || !threadId) {
    throw new Error("[ReplyWorker] Missing required accountId or threadId in job data.");
  }

  // BullMQ only retries when the processor THROWS. A transient AI failure therefore throws until the
  // last allowed attempt, and only then is the draft recorded as FAILED (a permanent failure is
  // recorded immediately). Without this, a single Gemini hiccup was final.
  const maxAttempts = job.opts?.attempts || 1;
  const isFinalAttempt = (job.attemptsMade || 0) + 1 >= maxAttempts;

  logger.info(`[ReplyWorker] Processing draft generation for thread ${threadId} (Account: ${accountId}, Tone: ${tone}, attempt ${(job.attemptsMade || 0) + 1}/${maxAttempts})...`);

  // 1. Locate ReplyThread record
  const thread = await getReplyThread(accountId, threadId);
  if (!thread) {
    throw new Error(`[ReplyWorker] ReplyThread not found for threadId ${threadId}`);
  }

  // 2. Fetch the reference inbound email record for metadata
  const latestEmail = await prisma.emailRecord.findUnique({
    where: { id: thread.latestEmailId },
  });

  if (!latestEmail) {
    await upsertDraftProposal(thread.id, {
      tone,
      status: "FAILED",
      failureCode: "EMAIL_RECORD_NOT_FOUND",
    });
    return { status: "FAILED", reason: "Reference email record not found." };
  }

  // 3. (The daily draft budget is reserved atomically at enqueue time, not here.)

  // 4. Transient In-Memory Email Body Fetch
  // ZERO-PERSISTENCE RULE: Inbound body is fetched on demand, held in a local variable,
  // passed to the model, and never written to PostgreSQL or logged.
  let cleanBodyText = "";
  try {
    if (mockBodyFetcherOverride) {
      cleanBodyText = await mockBodyFetcherOverride(thread.latestEmailId);
    } else {
      const client = await getAuthenticatedClient(accountId);
      const fetched = await fetchMessageBody(client, thread.latestEmailId, accountId);
      cleanBodyText = fetched.format === "html" ? stripHtmlTags(fetched.body) : fetched.body;
    }
  } catch (fetchErr) {
    logger.warn(`[ReplyWorker] Failed transient body fetch for ${thread.latestEmailId}: ${fetchErr.message}`);
    // If body fetch fails, fall back to snippet
    cleanBodyText = latestEmail.snippet || "";
  }

  // Bound body length to <= 4,000 characters
  cleanBodyText = String(cleanBodyText || "").slice(0, 4000);

  // 5. Generate reply draft with Gemini (or test mock)
  let aiResult;
  try {
    if (mockDraftGeneratorOverride) {
      aiResult = await mockDraftGeneratorOverride({
        sender: latestEmail.sender,
        subject: latestEmail.subject,
        body: cleanBodyText,
        tone,
      });
    } else {
      aiResult = await generateReplyDraftWithAI({
        sender: latestEmail.sender,
        subject: latestEmail.subject,
        body: cleanBodyText,
        tone,
      });
    }
  } catch (aiErr) {
    logger.error(`[ReplyWorker] Unhandled exception during draft generation: ${aiErr.message}`);
    if (!isFinalAttempt) {
      aiErr.isTransient = true;
      throw aiErr; // let BullMQ retry with jitter; the draft stays GENERATING
    }
    await upsertDraftProposal(thread.id, {
      tone,
      status: "FAILED",
      failureCode: "AI_GENERATION_EXCEPTION",
    });
    return { status: "FAILED", reason: aiErr.message };
  }

  // 6. Inspect AI Result
  if (!aiResult || !aiResult.success || !aiResult.data) {
    const failureCode = aiResult?.failureCode || "INVALID_AI_OUTPUT";
    logger.warn(`[ReplyWorker] Draft generation failed for thread ${threadId}: ${failureCode}`);

    if (TRANSIENT_AI_FAILURE_CODES.has(failureCode) && !isFinalAttempt) {
      const retryable = new Error(`[ReplyWorker] Transient AI failure (${failureCode}); retrying.`);
      retryable.isTransient = true;
      throw retryable;
    }

    await upsertDraftProposal(thread.id, {
      tone,
      status: "FAILED",
      failureCode,
    });

    return { status: "FAILED", failureCode, reason: aiResult?.reason };
  }

  const {
    urgency,
    suggestedSubject,
    suggestedBody,
    keyPointsAddressed = [],
    confidence = 0,
  } = aiResult.data;

  // 7. Persist generated draft proposal (one per thread)
  const draft = await upsertDraftProposal(thread.id, {
    tone,
    subject: suggestedSubject || `Re: ${latestEmail.subject}`,
    body: suggestedBody,
    keyPoints: keyPointsAddressed,
    confidence: typeof confidence === "number" ? confidence : 0.9,
    status: "GENERATED",
    failureCode: null,
  });

  // 8. Refine thread urgency if AI detected a valid urgency
  if (urgency && ["CRITICAL", "TODAY", "THIS_WEEK", "FLEXIBLE"].includes(urgency)) {
    await prisma.replyThread.update({
      where: { id: thread.id },
      data: { urgency },
    });
  }

  logger.info(`[ReplyWorker] Draft successfully generated for thread ${threadId} (Draft ID: ${draft.id})`);
  return { status: "GENERATED", draftId: draft.id, threadId };
}

/**
 * Initializes and starts the BullMQ Reply Worker.
 *
 * @param {string} [customUrl]
 * @returns {Promise<import("bullmq").Worker>}
 */
export async function startReplyWorker(customUrl = null) {
  const worker = await createWorker(
    QUEUE_NAMES.REPLY,
    processReplyJob,
    {
      concurrency: 2,
    }
  );

  console.log("🚀 [ReplyWorker] Started and listening on queue 'reply'");
  return worker;
}

export default {
  processReplyJob,
  startReplyWorker,
  setMockDraftGeneratorOverride,
  setMockBodyFetcherOverride,
};

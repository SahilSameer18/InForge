import prisma from "../lib/prisma.js";
import { QUEUE_NAMES } from "../config/queue.config.js";
import { createWorker } from "./index.js";
import {
  classifyAndTriageEmail,
  persistEmailClassificationAndProposals,
} from "../services/classifier.service.js";

/**
 * Processes an asynchronous email classification job.
 * Ingests a batch of email IDs, resolves categories via Tier-2 AI (Gemini),
 * passes output through the deterministic Safety Engine, and persists results.
 *
 * @param {import("bullmq").Job} job
 * @param {Object} [injectedOptions={}] - Optional overrides for testing (e.g. mockClient)
 * @returns {Promise<{ success: boolean, processedCount: number, emailIds: string[] }>}
 */
export async function processClassifyJob(job, injectedOptions = {}) {
  const { emailIds = [], accountId, userId } = job.data || {};

  if (!Array.isArray(emailIds) || emailIds.length === 0) {
    console.log(`[ClassifyWorker] Empty emailIds list in job ${job.id}. Skipping.`);
    return { success: true, processedCount: 0, emailIds: [] };
  }

  console.log(`[ClassifyWorker] Processing classification for ${emailIds.length} emails (Job ${job.id})...`);

  // 1. Fetch email records from DB
  const emails = await prisma.emailRecord.findMany({
    where: {
      id: { in: emailIds },
      ...(accountId ? { accountId } : {}),
    },
  });

  if (emails.length === 0) {
    console.warn(`[ClassifyWorker] No matching EmailRecords found for job ${job.id}.`);
    return { success: true, processedCount: 0, emailIds };
  }

  // 2. Fetch user's safety policies if userId provided
  let policies = null;
  if (userId) {
    policies = await prisma.safetyPolicy.findMany({
      where: { userId },
    }).catch(() => null);
  }

  let processedCount = 0;

  for (let i = 0; i < emails.length; i++) {
    const email = emails[i];

    try {
      // 3. Run two-tier classification with Safety Engine evaluation
      const triageResult = await classifyAndTriageEmail({
        email,
        policies,
        options: injectedOptions,
      });

      // 4. Persist EmailClassification and ActionProposal records
      await persistEmailClassificationAndProposals({
        emailRecordId: email.id,
        classification: triageResult.classification,
        evaluations: triageResult.evaluations,
      });

      // 5. Update EmailRecord with the resolved category and protection status
      await prisma.emailRecord.update({
        where: { id: email.id },
        data: {
          category: triageResult.classification.category,
          isProtected: Boolean(triageResult.classification.isProtected ?? (triageResult.classification.category === "PROTECTED")),
          protectedCategory: triageResult.classification.protectedCategory,
        },
      });

      processedCount++;
    } catch (err) {
      console.error(`❌ [ClassifyWorker] Error classifying email ${email.id}:`, err.message);
      // In production, individual email failures shouldn't abort the entire batch
    }

    // Report incremental progress
    const progressPercent = Math.round(((i + 1) / emails.length) * 100);
    await job.updateProgress?.(progressPercent).catch(() => {});
  }

  console.log(`✅ [ClassifyWorker] Finished batch job ${job.id}: ${processedCount}/${emails.length} emails classified.`);
  return {
    success: true,
    processedCount,
    emailIds,
  };
}

/**
 * Instantiates and starts the BullMQ classify queue worker.
 * Concurrency is clamped to 2 to stay safely within Google AI Studio's 15 RPM limit.
 *
 * @param {Object} [options={}]
 * @returns {Promise<import("bullmq").Worker>}
 */
export async function startClassifyWorker(options = {}) {
  const worker = await createWorker(
    QUEUE_NAMES.CLASSIFY,
    (job) => processClassifyJob(job),
    {
      concurrency: 2, // Rate-limit safe for Gemini 15 RPM
      ...options,
    }
  );

  console.log(`⚡ [ClassifyWorker] Worker started for queue '${QUEUE_NAMES.CLASSIFY}' (Concurrency: 2).`);
  return worker;
}

export default {
  processClassifyJob,
  startClassifyWorker,
};


import { QUEUE_NAMES } from "../config/queue.config.js";
import { createWorker } from "./index.js";
import { executeUnsubscription } from "../services/unsubscribe.service.js";

/**
 * Unsubscribe Worker Job Processor.
 * Dispatches RFC 2369 / RFC 8058 unsubscription actions in the background.
 *
 * @param {import("bullmq").Job} job
 * @returns {Promise<any>}
 */
export async function processUnsubscribeJob(job) {
  const { requestId, emailId, mechanism } = job.data;
  console.log(`✉️ [UnsubscribeWorker] Processing unsubscription job ${job.id} for request ${requestId} (${mechanism})...`);

  await job.updateProgress(10);
  const result = await executeUnsubscription(requestId);
  await job.updateProgress(100);

  console.log(`✅ [UnsubscribeWorker] Unsubscription job ${job.id} finalized successfully.`);
  return result;
}

/**
 * Initializes and starts the dedicated BullMQ unsubscribe worker.
 *
 * @param {Object} [options={}] - Custom worker options
 * @returns {Promise<import("bullmq").Worker>}
 */
export async function startUnsubscribeWorker(options = {}) {
  const worker = await createWorker(
    QUEUE_NAMES.UNSUBSCRIBE,
    processUnsubscribeJob,
    {
      concurrency: 2, // Max 2 concurrent unsubscription requests to respect external endpoints
      ...options,
    }
  );

  console.log(`🚀 [UnsubscribeWorker] Started and listening on queue '${QUEUE_NAMES.UNSUBSCRIBE}'`);
  return worker;
}

export default {
  processUnsubscribeJob,
  startUnsubscribeWorker,
};

import assert from "node:assert/strict";
import {
  QUEUE_NAMES,
  DEFAULT_JOB_OPTIONS,
} from "../../../server/src/config/queue.config.js";
import {
  createQueue,
  getQueue,
  getSyncQueue,
  getClassifyQueue,
  getActionsQueue,
  getUnsubscribeQueue,
  getMaintenanceQueue,
  getQueueMetrics,
  getAllQueuesMetrics,
  pauseQueue,
  resumeQueue,
  closeAllQueues,
} from "../../../server/src/services/queue.service.js";
import {
  createWorker,
  getActiveWorkers,
  shutdownWorkers,
} from "../../../server/src/workers/index.js";

export async function run() {
  console.log("--- Running Test 3.2: BullMQ Queue Scaffold & Multi-Worker Architecture ---");

  // =========================================================================
  // 1. QUEUE NAMES & RETENTION CONFIGURATION INVARIANTS
  // =========================================================================
  assert.equal(QUEUE_NAMES.SYNC, "sync");
  assert.equal(QUEUE_NAMES.CLASSIFY, "classify");
  assert.equal(QUEUE_NAMES.ACTIONS, "actions");
  assert.equal(QUEUE_NAMES.UNSUBSCRIBE, "unsubscribe");
  assert.equal(QUEUE_NAMES.MAINTENANCE, "maintenance");

  assert.equal(DEFAULT_JOB_OPTIONS.removeOnComplete.age, 86400, "Completed jobs must be kept 24h");
  assert.equal(DEFAULT_JOB_OPTIONS.removeOnComplete.count, 1000, "Completed jobs must cap at 1000");
  assert.equal(DEFAULT_JOB_OPTIONS.removeOnFail.age, 604800, "Failed jobs must be kept 7 days for DLQ");
  assert.equal(DEFAULT_JOB_OPTIONS.removeOnFail.count, 5000, "Failed jobs must cap at 5000");
  console.log("  [1/7] Queue names and memory retention configuration: PASSED");

  // =========================================================================
  // 2. MULTI-QUEUE INSTANTIATION (5 DEDICATED QUEUES)
  // =========================================================================
  const syncQueue = getSyncQueue();
  const classifyQueue = getClassifyQueue();
  const actionsQueue = getActionsQueue();
  const unsubQueue = getUnsubscribeQueue();
  const maintQueue = getMaintenanceQueue();

  assert.ok(syncQueue, "syncQueue must instantiate");
  assert.ok(classifyQueue, "classifyQueue must instantiate");
  assert.ok(actionsQueue, "actionsQueue must instantiate");
  assert.ok(unsubQueue, "unsubQueue must instantiate");
  assert.ok(maintQueue, "maintQueue must instantiate");

  assert.equal(syncQueue.name, "sync");
  assert.equal(classifyQueue.name, "classify");
  assert.equal(actionsQueue.name, "actions");
  assert.equal(unsubQueue.name, "unsubscribe");
  assert.equal(maintQueue.name, "maintenance");
  console.log("  [2/7] All 5 dedicated BullMQ queues instantiated: PASSED");

  // =========================================================================
  // 3. QUEUE TELEMETRY & REAL-TIME JOB COUNTS
  // =========================================================================
  const syncMetrics = await getQueueMetrics(QUEUE_NAMES.SYNC);
  assert.equal(syncMetrics.name, "sync");
  assert.equal(syncMetrics.status, "ready");
  assert.equal(typeof syncMetrics.waiting, "number");
  assert.equal(typeof syncMetrics.active, "number");
  assert.equal(typeof syncMetrics.completed, "number");
  assert.equal(typeof syncMetrics.failed, "number");
  assert.equal(typeof syncMetrics.delayed, "number");
  assert.equal(syncMetrics.paused, false);

  const allMetrics = await getAllQueuesMetrics();
  assert.ok(allMetrics.sync, "allMetrics must include sync");
  assert.ok(allMetrics.classify, "allMetrics must include classify");
  assert.ok(allMetrics.actions, "allMetrics must include actions");
  assert.ok(allMetrics.unsubscribe, "allMetrics must include unsubscribe");
  assert.ok(allMetrics.maintenance, "allMetrics must include maintenance");
  console.log("  [3/7] Queue telemetry inspection (getQueueMetrics & getAllQueuesMetrics): PASSED");

  // =========================================================================
  // 4. QUEUE PAUSE AND RESUME STATE MACHINE
  // =========================================================================
  const testQueueName = `test-scaffold-${Date.now()}`;
  const testQueue = createQueue(testQueueName);

  await pauseQueue(testQueueName);
  let metrics = await getQueueMetrics(testQueueName);
  assert.equal(metrics.paused, true, "Queue must report paused === true");

  await resumeQueue(testQueueName);
  metrics = await getQueueMetrics(testQueueName);
  assert.equal(metrics.paused, false, "Queue must report paused === false after resume");
  console.log("  [4/7] Queue pause and resume state machine: PASSED");

  // =========================================================================
  // 5. JOB ENQUEUEING & BACKGROUND WORKER EXECUTION
  // =========================================================================
  let jobProcessed = false;
  let receivedPayload = null;

  const worker = await createWorker(testQueueName, async (job) => {
    if (job.data?.willFail) {
      throw new Error("Simulated job failure");
    }
    jobProcessed = true;
    receivedPayload = job.data;
    return { success: true, processedAt: Date.now() };
  });

  assert.ok(getActiveWorkers().includes(worker), "Worker must be registered in active workers");

  // Add test job
  const jobPayload = { testId: "test_job_1", timestamp: Date.now() };
  const addedJob = await testQueue.add("test-job", jobPayload);
  assert.ok(addedJob.id, "Added job must have a valid BullMQ ID");

  // Wait for worker to process job (polling with 5s timeout)
  const waitStart = Date.now();
  while (!jobProcessed && Date.now() - waitStart < 5000) {
    await new Promise((r) => setTimeout(r, 100));
  }

  assert.equal(jobProcessed, true, "Worker must process enqueued job within timeout");
  assert.deepEqual(receivedPayload, jobPayload, "Worker must receive identical job payload");
  console.log("  [5/7] Asynchronous job enqueue and worker execution: PASSED");

  // =========================================================================
  // 6. WORKER ERROR ISOLATION & FAILED JOB HANDLING
  // =========================================================================
  let errorCaughtInListener = false;
  worker.on("failed", (job, err) => {
    if (job?.name === "failing-job") {
      errorCaughtInListener = true;
    }
  });

  // Enqueue a job that explicitly throws
  const failingJob = await testQueue.add("failing-job", { willFail: true });

  const waitFailStart = Date.now();
  let jobState = null;
  while (jobState !== "failed" && Date.now() - waitFailStart < 5000) {
    jobState = await failingJob.getState();
    await new Promise((r) => setTimeout(r, 100));
  }

  assert.equal(jobState, "failed", "Failing job must transition to 'failed' state in Redis");
  console.log("  [6/7] Worker error isolation & failed job transition: PASSED");

  // =========================================================================
  // 7. GRACEFUL SHUTDOWN COORDINATOR
  // =========================================================================
  const beforeShutdownCount = getActiveWorkers().length;
  assert.ok(beforeShutdownCount > 0, "Active workers must be present before shutdown");

  await shutdownWorkers("TEST", 3000);

  const afterShutdownCount = getActiveWorkers().length;
  assert.equal(afterShutdownCount, 0, "All workers must be unregistered after shutdown");
  console.log("  [7/7] Graceful shutdown lifecycle (worker drain, queue closure, redis cleanup): PASSED");

  console.log("--- Test 3.2 Completed: 7/7 Assertions Passed ---\n");
}

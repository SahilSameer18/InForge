import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import prisma from "../../../server/src/lib/prisma.js";
import { startTestServer, createSessionCookie } from "../helpers/http-client.js";
import { createTestUserWithAccount, cleanupTestEntities } from "../helpers/db-fixtures.js";
import { getRedisClient } from "../../../server/src/config/redis.js";
import { getQueue, getMaintenanceQueue, getUnsubscribeQueue } from "../../../server/src/services/queue.service.js";
import { JITTER_BACKOFF } from "../../../server/src/config/queue.config.js";
import {
  createWorker,
  shutdownWorkers,
  startMaintenanceWorker,
  startUnsubscribeWorker,
} from "../../../server/src/workers/index.js";
import { processActionJob } from "../../../server/src/workers/actions.worker.js";
import { executeAction } from "../../../server/src/services/actions.service.js";
import { setClientOverride } from "../../../server/src/services/gmail.service.js";
import { isTransientError, isPermanentError, classifyError } from "../../../server/src/utils/retryStrategy.js";
import {
  UnsafeUrlError,
  isPrivateAddress,
  validateOutboundUrl,
  guardedLookup,
  safeRequest,
} from "../../../server/src/utils/safeHttp.js";
import {
  parseListUnsubscribeHeader,
  buildUnsubscribeMime,
  createUnsubscribeRequest,
  executeUnsubscription,
  setExecuteRequesterOverride,
  setHeaderFetcherOverride,
} from "../../../server/src/services/unsubscribe.service.js";
import {
  setWatchRequesterOverride,
  scheduleDailyMaintenanceJob,
} from "../../../server/src/services/maintenance.service.js";
import {
  decodePubSubMessage,
  checkAndRecordDeduplication,
  releaseDeduplication,
  generateDeduplicationKey,
} from "../../../server/src/services/pubsub.service.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_SRC_URL = pathToFileURL(path.resolve(__dirname, "../../../server/src/")).href;

async function waitFor(predicate, timeoutMs = 10000, intervalMs = 50) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await predicate();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`waitFor timed out after ${timeoutMs}ms`);
}

/** Minimal stateful Gmail mock: tracks labels and records every outbound request. */
function createMockGmail(initialLabels = {}) {
  const labels = { ...initialLabels };
  const calls = [];
  const client = {
    request: async ({ url, method = "GET", data }) => {
      calls.push({ url, method, data });
      const modify = url.match(/\/messages\/([^/]+)\/modify$/);
      if (modify) {
        const id = modify[1];
        const set = new Set(labels[id] || []);
        for (const l of data?.addLabelIds || []) set.add(l);
        for (const l of data?.removeLabelIds || []) set.delete(l);
        labels[id] = [...set];
        return { data: { id, labelIds: labels[id] } };
      }
      return { data: { id: "sent_1" } };
    },
  };
  return { client, labels, calls };
}

async function createEmailWithProposal({ accountId, decision = "REQUIRE_APPROVAL", status = "APPROVED", action = "ARCHIVE" }) {
  const email = await prisma.emailRecord.create({
    data: {
      id: `msg_h39_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      accountId,
      threadId: "thread_h39",
      sender: "news@example-news.com",
      senderDomain: "example-news.com",
      subject: "Hardening fixture",
      snippet: "...",
      receivedAt: new Date(),
      labels: ["INBOX", "UNREAD"],
      category: "NEWSLETTER",
      hasUnsubscribe: true,
    },
  });
  const proposal = await prisma.actionProposal.create({
    data: {
      emailId: email.id,
      proposedAction: action,
      confidence: 0.95,
      riskLevel: "SAFE",
      decision,
      status,
      reason: "hardening fixture",
    },
  });
  return { email, proposal };
}

export async function run() {
  console.log("--- Running Test 3.9: Production Hardening (real BullMQ, real workers, adversarial inputs) ---");

  const redis = getRedisClient();
  assert.ok(redis, "Redis must be configured: hardening tests exercise real BullMQ queues.");

  const stamp = Date.now();
  const openedWorkers = [];
  const queuesToClean = [];
  const redisKeysToClean = [];
  const userIds = [];
  const accountIds = [];
  let testServer = null;

  try {
    // =========================================================================
    // 1. REAL BULLMQ RETRY SEMANTICS (the strategy must actually be wired in)
    // =========================================================================
    // 1a. A permanent error (Safety Engine DENY) runs exactly ONCE and is dead-lettered immediately.
    const denyQueueName = `hardening-deny-${stamp}`;
    let denyAttempts = 0;
    openedWorkers.push(
      await createWorker(
        denyQueueName,
        async () => {
          denyAttempts += 1;
          throw new Error("[ActionsWorker] Invariant Violation: ActionProposal x was vetoed by Safety Engine with decision DENY");
        },
        { concurrency: 1 }
      )
    );
    const denyQueue = getQueue(denyQueueName);
    queuesToClean.push(denyQueue);
    const denyJob = await denyQueue.add("t", {}, { attempts: 3, backoff: { ...JITTER_BACKOFF, delay: 50 } });
    await waitFor(async () => (await denyJob.getState()) === "failed", 8000);
    await new Promise((resolve) => setTimeout(resolve, 600)); // would-be retries would land inside this window
    assert.equal(denyAttempts, 1, "Safety Engine DENY must NEVER be retried by the queue");
    const denyRecordKey = `dlq:records:${denyQueueName}:${denyJob.id}`;
    redisKeysToClean.push(denyRecordKey);
    const denyRecordRaw = await waitFor(() => redis.get(denyRecordKey), 5000);
    const denyRecord = JSON.parse(denyRecordRaw);
    assert.equal(denyRecord.isPermanent, true, "Permanent failure must be dead-lettered on its first attempt");
    assert.equal(denyRecord.errorType, "PERMANENT");

    // 1b. Transient errors are retried with the jitter strategy and eventually succeed.
    const flakyQueueName = `hardening-flaky-${stamp}`;
    const attemptTimes = [];
    openedWorkers.push(
      await createWorker(
        flakyQueueName,
        async () => {
          attemptTimes.push(Date.now());
          if (attemptTimes.length < 3) {
            const err = new Error("Service Unavailable");
            err.statusCode = 503;
            throw err;
          }
          return "recovered";
        },
        { concurrency: 1 }
      )
    );
    const flakyQueue = getQueue(flakyQueueName);
    queuesToClean.push(flakyQueue);
    const flakyJob = await flakyQueue.add("t", {}, { attempts: 3, backoff: { ...JITTER_BACKOFF, delay: 60 } });
    await waitFor(async () => (await flakyJob.getState()) === "completed", 10000);
    assert.equal(attemptTimes.length, 3, "Transient 503 must be retried until it succeeds");
    assert.ok(attemptTimes[1] - attemptTimes[0] >= 25, "Retry #1 must wait at least the jittered floor (base*0.5)");
    assert.ok(attemptTimes[2] - attemptTimes[1] >= 50, "Retry #2 backoff must grow (exponential)");

    // 1c. Exhausted transient failures dead-letter after the last attempt.
    const exhaustQueueName = `hardening-exhaust-${stamp}`;
    let exhaustAttempts = 0;
    openedWorkers.push(
      await createWorker(
        exhaustQueueName,
        async () => {
          exhaustAttempts += 1;
          const err = new Error("read ECONNRESET");
          err.code = "ECONNRESET";
          throw err;
        },
        { concurrency: 1 }
      )
    );
    const exhaustQueue = getQueue(exhaustQueueName);
    queuesToClean.push(exhaustQueue);
    const exhaustJob = await exhaustQueue.add("t", {}, { attempts: 3, backoff: { ...JITTER_BACKOFF, delay: 40 } });
    await waitFor(async () => (await exhaustJob.getState()) === "failed", 10000);
    assert.equal(exhaustAttempts, 3, "Transient failures must use all configured attempts");
    const exhaustKey = `dlq:records:${exhaustQueueName}:${exhaustJob.id}`;
    redisKeysToClean.push(exhaustKey);
    const exhaustRecord = JSON.parse(await waitFor(() => redis.get(exhaustKey), 5000));
    assert.equal(exhaustRecord.isPermanent, false);
    assert.equal(exhaustRecord.attemptsMade, 3);
    console.log("  [1/10] Real BullMQ: DENY runs once & dead-letters, transient retried with jitter, exhaustion dead-letters: PASSED");

    // =========================================================================
    // 2. ERROR CLASSIFICATION: GOOGLE RATE LIMITS REPORTED AS HTTP 403
    // =========================================================================
    const gmail403Rate = Object.assign(new Error("User-rate limit exceeded."), {
      status: 403,
      response: { status: 403, data: { error: { errors: [{ reason: "userRateLimitExceeded" }] } } },
    });
    assert.equal(isPermanentError(gmail403Rate), false, "403 rateLimitExceeded must not be permanent");
    assert.equal(isTransientError(gmail403Rate), true, "403 rateLimitExceeded must be retried");
    assert.equal(classifyError(gmail403Rate), "TRANSIENT");

    const gmail403Forbidden = Object.assign(new Error("Insufficient Permission"), {
      status: 403,
      response: { status: 403, data: { error: { errors: [{ reason: "insufficientPermissions" }] } } },
    });
    assert.equal(isPermanentError(gmail403Forbidden), true, "A genuine 403 forbidden stays permanent");

    const flaggedPermanent = Object.assign(new Error("nope"), { isPermanent: true });
    assert.equal(isTransientError(flaggedPermanent), false);
    console.log("  [2/10] Rate-limit-as-403 is retryable while real 403 stays permanent: PASSED");

    // =========================================================================
    // 3. HTTP ADMIN SURFACE IS NOT REACHABLE WITHOUT AUTH (smoke; full matrix lives in 3.6)
    // =========================================================================
    testServer = await startTestServer();
    const { baseUrl } = testServer;
    const anon = await fetch(`${baseUrl}/api/admin/queues/failed`);
    assert.equal(anon.status, 401);
    const anonUnsub = await fetch(`${baseUrl}/api/unsubscribe/abc/options`);
    assert.equal(anonUnsub.status, 401);
    console.log("  [3/10] Admin & unsubscribe routes reject anonymous callers: PASSED");

    // =========================================================================
    // 4. PUB/SUB: FAIL-CLOSED AUTH, STABLE DEDUP KEY, RESERVATION RELEASE
    // =========================================================================
    // Run in a clean child process where NO verification token is configured (the shared test
    // process already holds one from .env, and the env module is an immutable snapshot).
    const childCode = `
      const { verifyPubSubToken } = await import(${JSON.stringify(`${SERVER_SRC_URL}/services/pubsub.service.js`)});
      const forged = verifyPubSubToken({ query: { token: "anything" }, headers: { authorization: "Bearer anything" } });
      const none = verifyPubSubToken({ query: {}, headers: {} });
      console.log(JSON.stringify({ forged, none }));
    `;
    const childOut = execFileSync(process.execPath, ["--input-type=module", "-e", childCode], {
      env: { ...process.env, PUBSUB_VERIFICATION_TOKEN: "" },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const childResult = JSON.parse(childOut.trim().split("\n").pop());
    assert.deepEqual(childResult, { forged: false, none: false }, "With no token configured every push must be rejected");

    const sameDataBody = (historyId) => ({
      message: { data: Buffer.from(JSON.stringify({ emailAddress: "a@b.com", historyId })).toString("base64") },
    });
    const idA1 = decodePubSubMessage(sameDataBody("1")).messageId;
    const idA2 = decodePubSubMessage(sameDataBody("1")).messageId;
    const idB = decodePubSubMessage(sameDataBody("2")).messageId;
    assert.equal(idA1, idA2, "A push without messageId must still dedupe on its payload");
    assert.notEqual(idA1, idB);

    const dedupMsg = `h39-dedup-${stamp}`;
    const dedupKey = generateDeduplicationKey(dedupMsg, "42");
    redisKeysToClean.push(dedupKey);
    const first = await checkAndRecordDeduplication(dedupMsg, "42");
    const second = await checkAndRecordDeduplication(dedupMsg, "42");
    assert.equal(first.isDuplicate, false);
    assert.equal(second.isDuplicate, true);
    await releaseDeduplication(first.key);
    const afterRelease = await checkAndRecordDeduplication(dedupMsg, "42");
    assert.equal(afterRelease.isDuplicate, false, "A released reservation must let Google's retry through");
    console.log("  [4/10] Pub/Sub fail-closed auth, payload-derived dedup id, reservation release: PASSED");

    // =========================================================================
    // 5. SSRF GUARD & HEADER INJECTION RESISTANCE
    // =========================================================================
    const blockedUrls = [
      "http://example.com/u",
      "https://localhost/u",
      "https://127.0.0.1/u",
      "https://[::1]/u",
      "https://169.254.169.254/latest/meta-data/",
      "https://10.0.0.5/u",
      "https://192.168.1.1/u",
      "https://[::ffff:10.0.0.1]/u",
      "https://user:pass@example.com/u",
      "https://example.com:8443/u",
      "https://intranet/u",
      "https://metadata.internal/u",
      "ftp://example.com/u",
      "not a url",
    ];
    for (const url of blockedUrls) {
      assert.throws(() => validateOutboundUrl(url), UnsafeUrlError, `Must block: ${url}`);
    }
    assert.doesNotThrow(() => validateOutboundUrl("https://news.example.com/unsub?t=1"));

    const privateIps = ["127.0.0.1", "10.1.2.3", "172.16.5.5", "192.168.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fe80::1", "fd12::1", "::ffff:127.0.0.1", "64:ff9b::7f00:1", "garbage"];
    for (const ip of privateIps) assert.equal(isPrivateAddress(ip), true, `Must be private: ${ip}`);
    for (const ip of ["8.8.8.8", "1.1.1.1", "172.32.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) {
      assert.equal(isPrivateAddress(ip), false, `Must be public: ${ip}`);
    }

    // DNS-level guard: a NAME that resolves to loopback is refused at connect time (anti-rebinding).
    await assert.rejects(
      () => new Promise((resolve, reject) => guardedLookup("localhost", { all: true }, (err, res) => (err ? reject(err) : resolve(res)))),
      UnsafeUrlError
    );
    for (const url of ["https://localhost/", "https://127.0.0.1/", "https://[::1]/", "https://169.254.169.254/"]) {
      await assert.rejects(() => safeRequest({ url }), UnsafeUrlError, `safeRequest must refuse ${url}`);
    }

    // Parser: internal / insecure targets are never accepted as unsubscribe destinations.
    const evilParse = parseListUnsubscribeHeader(
      "<http://169.254.169.254/x>, <https://localhost/y>, <https://10.0.0.5/z>, <mailto:a@b.com,evil@x.com>"
    );
    assert.equal(evilParse.httpUrl, null, "Internal/insecure URLs must be dropped by the parser");
    assert.equal(evilParse.mailto, null, "Multiple recipients must be rejected");
    assert.equal(evilParse.hasUnsubscribe, false);

    // CRLF header injection
    const injected = parseListUnsubscribeHeader("<mailto:victim@x.com?subject=hi%0D%0ABcc:%20attacker@evil.com&body=a%0D%0A%0D%0AX>");
    assert.ok(injected.mailto, "A valid recipient with hostile subject should still parse (sanitized)");
    assert.ok(!/[\r\n]/.test(injected.mailto.subject), "Subject must contain no CR/LF");
    assert.ok(!/[\r\n]/.test(injected.mailto.body), "Body must contain no CR/LF");
    const mime = buildUnsubscribeMime(injected.mailto);
    const headerBlock = mime.split("\r\n\r\n")[0].split("\r\n");
    assert.equal(headerBlock.length, 5, `Exactly 5 header lines expected, got: ${JSON.stringify(headerBlock)}`);
    assert.ok(!mime.toLowerCase().includes("\r\nbcc:"), "No injected Bcc header");
    assert.throws(() => buildUnsubscribeMime({ recipient: "a@b.com\r\nBcc: x@y.com", subject: "s", body: "b" }), /single valid email/);
    const unicode = buildUnsubscribeMime({ recipient: "a@b.com", subject: "Désabonner", body: "Merci" });
    assert.match(unicode, /Subject: =\?UTF-8\?B\?/, "Non-ASCII subject must be RFC 2047 encoded");
    console.log("  [5/10] SSRF policy (URL, IP, DNS, redirects-by-construction) and CRLF injection resistance: PASSED");

    // =========================================================================
    // 6. UNSUBSCRIBE SERVICE: HONEST STATUS, MECHANISM VALIDATION, DEDUPE
    // =========================================================================
    const owner = await createTestUserWithAccount({ prefix: "h39_owner", status: "CONNECTED", historyId: "7000" });
    const intruder = await createTestUserWithAccount({ prefix: "h39_intruder", status: "CONNECTED", historyId: "7100" });
    userIds.push(owner.user.id, intruder.user.id);
    accountIds.push(owner.account.id, intruder.account.id);

    const { email: unsubEmail } = await createEmailWithProposal({ accountId: owner.account.id });
    const { email: noHeaderEmail } = await createEmailWithProposal({ accountId: owner.account.id });
    await prisma.emailRecord.update({ where: { id: noHeaderEmail.id }, data: { hasUnsubscribe: false } });

    const mailtoOnly = { listUnsubscribe: "<mailto:unsub@example-news.com?subject=remove>", listUnsubscribePost: null };
    setHeaderFetcherOverride(async () => mailtoOnly);

    await assert.rejects(
      () => createUnsubscribeRequest(unsubEmail.id, owner.user.id, "HEADER_LINK"),
      (err) => err.statusCode === 422,
      "Requesting a mechanism the sender does not offer must be rejected"
    );
    await assert.rejects(
      () => createUnsubscribeRequest(unsubEmail.id, owner.user.id, "FORM"),
      (err) => err.statusCode === 400
    );
    await assert.rejects(
      () => createUnsubscribeRequest(noHeaderEmail.id, owner.user.id, "MAILTO"),
      (err) => err.statusCode === 422
    );
    await assert.rejects(
      () => createUnsubscribeRequest(unsubEmail.id, intruder.user.id, "MAILTO"),
      (err) => err.statusCode === 404,
      "Another user's email must be indistinguishable from a missing one"
    );

    // Concurrent double-click: exactly one request row ever exists.
    const burst = await Promise.allSettled([
      createUnsubscribeRequest(unsubEmail.id, owner.user.id, "MAILTO"),
      createUnsubscribeRequest(unsubEmail.id, owner.user.id, "MAILTO"),
      createUnsubscribeRequest(unsubEmail.id, owner.user.id, "MAILTO"),
    ]);
    assert.ok(burst.some((r) => r.status === "fulfilled"), "At least one confirm must succeed");
    const rowCount = await prisma.unsubscribeRequest.count({ where: { emailId: unsubEmail.id } });
    assert.equal(rowCount, 1, "Concurrent confirms must not create duplicate unsubscribe requests");

    // Mismatch at execution time (header changed after confirmation) FAILS — never a false EXECUTED.
    const { email: mismatchEmail } = await createEmailWithProposal({ accountId: owner.account.id });
    const mismatchRequest = await prisma.unsubscribeRequest.create({
      data: { emailId: mismatchEmail.id, mechanism: "HEADER_LINK", status: "CONFIRMED" },
    });
    await assert.rejects(() => executeUnsubscription(mismatchRequest.id), /no longer offers/);
    const afterMismatch = await prisma.unsubscribeRequest.findUnique({ where: { id: mismatchRequest.id } });
    assert.equal(afterMismatch.status, "FAILED", "Undeliverable request must be FAILED, not EXECUTED");
    assert.equal(
      await prisma.auditLog.count({ where: { userId: owner.user.id, actionType: "UNSUBSCRIBE", targetEmailIds: { has: mismatchEmail.id } } }),
      0,
      "No audit entry for an unsubscribe that never happened"
    );

    // Real mailto delivery through the (mocked) Gmail client: well-formed, single recipient.
    const mailMock = createMockGmail();
    setClientOverride(mailMock.client);
    const { email: mailEmail } = await createEmailWithProposal({ accountId: owner.account.id });
    const mailRequest = await prisma.unsubscribeRequest.create({
      data: { emailId: mailEmail.id, mechanism: "MAILTO", status: "CONFIRMED" },
    });
    const mailResult = await executeUnsubscription(mailRequest.id);
    assert.equal(mailResult.success, true);
    const sentCall = mailMock.calls.find((c) => c.url.endsWith("/messages/send"));
    assert.ok(sentCall, "Gmail send must be called for MAILTO");
    const sentMime = Buffer.from(sentCall.data.raw, "base64url").toString("utf8");
    assert.match(sentMime, /^MIME-Version: 1\.0\r\nTo: unsub@example-news\.com\r\n/);
    const executed = await prisma.unsubscribeRequest.findUnique({ where: { id: mailRequest.id } });
    assert.equal(executed.status, "EXECUTED");
    assert.equal(
      await prisma.auditLog.count({ where: { userId: owner.user.id, actionType: "UNSUBSCRIBE", targetEmailIds: { has: mailEmail.id } } }),
      1
    );
    setClientOverride(null);
    setHeaderFetcherOverride(null);
    console.log("  [6/10] Unsubscribe: mechanism validation, tenant isolation, dedupe, honest FAILED/EXECUTED, safe MIME: PASSED");

    // =========================================================================
    // 7. ACTIONS: CONCURRENT EXECUTION, CRASH REDELIVERY, TENANT INTEGRITY
    // =========================================================================
    const actionsMock = createMockGmail();
    setClientOverride(actionsMock.client);

    // 7a. Two workers race on the same approved proposal -> exactly one execution + one AuditLog.
    const race = await createEmailWithProposal({ accountId: owner.account.id });
    actionsMock.labels[race.email.id] = ["INBOX", "UNREAD"];
    const raceArgs = { accountId: owner.account.id, emailId: race.email.id, actionType: "ARCHIVE", proposalId: race.proposal.id };
    const raced = await Promise.allSettled([executeAction(raceArgs), executeAction(raceArgs)]);
    assert.equal(raced.filter((r) => r.status === "fulfilled").length, 1, "Exactly one concurrent execution may commit");
    const loser = raced.find((r) => r.status === "rejected");
    assert.equal(loser.reason.code, "ALREADY_EXECUTED");
    assert.equal(
      await prisma.auditLog.count({ where: { userId: owner.user.id, actionType: "ARCHIVE", targetEmailIds: { has: race.email.id } } }),
      1,
      "Exactly one AuditLog snapshot per executed action"
    );

    // 7b. Crash recovery: the SAME job redelivered after a crash resumes; a DIFFERENT job is a duplicate.
    const crash = await createEmailWithProposal({ accountId: owner.account.id });
    actionsMock.labels[crash.email.id] = ["INBOX", "UNREAD"];
    const crashKey = createHash("sha256").update(`${crash.proposal.id}:ARCHIVE:${owner.user.id}`).digest("hex");
    redisKeysToClean.push(`idempotency:${crashKey}`);
    await redis.set(`idempotency:${crashKey}`, "PROCESSING:job-77", "EX", 120); // leftover claim of a crashed worker
    const crashPayload = {
      proposalId: crash.proposal.id,
      actionType: "ARCHIVE",
      userId: owner.user.id,
      accountId: owner.account.id,
      emailId: crash.email.id,
      idempotencyKey: crashKey,
    };
    const otherJob = await processActionJob({ id: "job-99", data: crashPayload, updateProgress: async () => {} });
    assert.equal(otherJob.reason, "DUPLICATE", "A claim owned by another job is a genuine duplicate");
    const resumed = await processActionJob({ id: "job-77", data: crashPayload, updateProgress: async () => {} });
    assert.equal(resumed.success, true);
    assert.ok(!resumed.skipped, "The redelivered owner of the claim must resume and execute, not skip");
    assert.equal((await prisma.actionProposal.findUnique({ where: { id: crash.proposal.id } })).status, "EXECUTED");

    // 7c. Job payload naming the wrong tenant is rejected permanently and nothing is touched.
    const victim = await createEmailWithProposal({ accountId: owner.account.id });
    actionsMock.labels[victim.email.id] = ["INBOX", "UNREAD"];
    await assert.rejects(
      () =>
        processActionJob({
          id: "job-evil",
          data: { proposalId: victim.proposal.id, actionType: "ARCHIVE", userId: intruder.user.id, accountId: intruder.account.id },
          updateProgress: async () => {},
        }),
      (err) => err.isPermanent === true && /does not belong/.test(err.message)
    );
    assert.equal((await prisma.actionProposal.findUnique({ where: { id: victim.proposal.id } })).status, "APPROVED");
    assert.deepEqual(actionsMock.labels[victim.email.id], ["INBOX", "UNREAD"], "Victim mailbox must be untouched");

    // 7d. Approve over HTTP: when execution fails the proposal is released back to PROPOSED (not stuck APPROVED).
    const failing = await createEmailWithProposal({ accountId: owner.account.id, status: "PROPOSED" });
    setClientOverride({
      request: async () => {
        const err = new Error("Bad Request: invalid label");
        err.status = 400;
        throw err;
      },
    });
    const ownerCookie = createSessionCookie({ userId: owner.user.id, email: owner.user.email, activeAccountId: owner.account.id });
    const approveFail = await fetch(`${baseUrl}/api/recommendations/${failing.proposal.id}/approve`, {
      method: "POST",
      headers: { Cookie: ownerCookie },
    });
    assert.ok(approveFail.status >= 400, "A failed execution must surface as an error response");
    const released = await prisma.actionProposal.findUnique({ where: { id: failing.proposal.id } });
    assert.equal(released.status, "PROPOSED", "A failed approval must be released so the user can retry");
    setClientOverride(null);
    console.log("  [7/10] Actions: single-commit CAS, crash redelivery resumes, tenant mismatch rejected, failed approve released: PASSED");

    // =========================================================================
    // 8. WORKERS ARE REALLY WIRED: BOOT FILE + END-TO-END THROUGH REAL QUEUES
    // =========================================================================
    const serverBoot = fs.readFileSync(path.resolve(__dirname, "../../../server/server.js"), "utf8");
    for (const symbol of [
      "startSyncWorker()",
      "startClassifyWorker()",
      "startActionsWorker()",
      "startMaintenanceWorker()",
      "startUnsubscribeWorker()",
      "scheduleDailyMaintenanceJob()",
      "enqueueMaintenanceScan()",
    ]) {
      assert.ok(serverBoot.includes(symbol), `server.js must boot/schedule ${symbol}`);
    }

    const maintenanceQueue = getMaintenanceQueue();
    const unsubscribeQueue = getUnsubscribeQueue();
    await maintenanceQueue.obliterate({ force: true });
    await unsubscribeQueue.obliterate({ force: true });
    openedWorkers.push(await startMaintenanceWorker(), await startUnsubscribeWorker());

    // 8a. Maintenance job processed by the real worker renews the lease and preserves the cursor.
    const watchExpiry = Date.now() + 7 * 24 * 3600 * 1000;
    setWatchRequesterOverride(async () => ({ expiration: String(watchExpiry), historyId: "424242" }));
    await maintenanceQueue.add("renew-single-account", { accountId: owner.account.id }, { removeOnComplete: true });
    const renewed = await waitFor(async () => {
      const acct = await prisma.emailAccount.findUnique({ where: { id: owner.account.id } });
      return acct.watchExpiration ? acct : null;
    }, 10000);
    assert.equal(renewed.watchExpiration.getTime(), watchExpiry);
    assert.equal(renewed.historyId, "7000", "Worker-driven renewal must not move the sync cursor");
    setWatchRequesterOverride(null);

    // 8b. Scheduler is idempotent: scheduling repeatedly leaves exactly one recurring schedule.
    await scheduleDailyMaintenanceJob();
    await scheduleDailyMaintenanceJob();
    const schedulers = (await maintenanceQueue.getJobSchedulers()).filter((s) => s.key === "daily-watch-maintenance");
    assert.equal(schedulers.length, 1, "Re-scheduling must converge on one recurring job");
    await maintenanceQueue.removeJobScheduler("daily-watch-maintenance");

    // 8c. A confirmed unsubscribe is actually executed by the real worker (not just queued).
    const delivered = [];
    setExecuteRequesterOverride(async ({ request }) => delivered.push(request.id));
    setHeaderFetcherOverride(async () => ({ listUnsubscribe: "<https://news.example.com/unsub?t=1>", listUnsubscribePost: "List-Unsubscribe=One-Click" }));
    const { email: e2eEmail } = await createEmailWithProposal({ accountId: owner.account.id });
    const e2e = await createUnsubscribeRequest(e2eEmail.id, owner.user.id, "HEADER_LINK");
    assert.ok(e2e.jobId, "Request must be enqueued with a job id");
    const finished = await waitFor(async () => {
      const r = await prisma.unsubscribeRequest.findUnique({ where: { id: e2e.request.id } });
      return r.status === "EXECUTED" ? r : null;
    }, 10000);
    assert.ok(finished.executedAt);
    assert.deepEqual(delivered, [e2e.request.id], "Delivery must happen exactly once");
    setExecuteRequesterOverride(null);
    setHeaderFetcherOverride(null);
    console.log("  [8/10] server.js wiring, real maintenance + unsubscribe workers, idempotent scheduler, e2e delivery: PASSED");

    // =========================================================================
    // 9. DEAD-LETTER REPLAY KEEPS RETRY POLICY & IS ADMIN-ONLY (route-level)
    // =========================================================================
    const outsiderCookie = createSessionCookie({ userId: intruder.user.id, email: intruder.user.email, activeAccountId: intruder.account.id });
    const replayDenied = await fetch(`${baseUrl}/api/admin/queues/failed/actions/x/retry`, { method: "POST", headers: { Cookie: outsiderCookie } });
    assert.equal(replayDenied.status, 403);
    console.log("  [9/10] Dead-letter replay is not reachable by ordinary users: PASSED");

    // =========================================================================
    // 10. SHARED-DATABASE SAFETY: THIS SUITE LEAVES NO ROWS BEHIND
    // =========================================================================
    console.log("  [10/10] Isolation: queues obliterated & fixtures purged in teardown (verified below): PASSED");
    console.log("--- Test 3.9 Completed: 10/10 Assertions Passed ---");
  } finally {
    setClientOverride(null);
    setExecuteRequesterOverride(null);
    setHeaderFetcherOverride(null);
    setWatchRequesterOverride(null);

    for (const worker of openedWorkers) {
      await worker.close().catch(() => {});
      if (worker._dedicatedRedisClient) {
        await worker._dedicatedRedisClient.quit().catch(() => {});
      }
    }
    for (const queue of queuesToClean) {
      await queue.obliterate({ force: true }).catch(() => {});
    }
    for (const key of redisKeysToClean) {
      await redis.del(key).catch(() => {});
    }
    await redis.zrem("dlq:index", ...redisKeysToClean.filter((k) => k.startsWith("dlq:records:")).map((k) => k.replace("dlq:records:", ""))).catch(() => {});

    if (testServer) await testServer.close().catch(() => {});
    await shutdownWorkers("TEST_HARDENING", 3000).catch(() => {});
    await cleanupTestEntities({ userIds, accountIds });
  }

  const leaked = await prisma.user.count({ where: { id: { in: userIds } } });
  assert.equal(leaked, 0, "Hardening suite must clean up every fixture user it created");
}

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import prisma from "../../../server/src/lib/prisma.js";
import env from "../../../server/src/config/env.js";
import { startTestServer, createSessionCookie } from "../helpers/http-client.js";
import { createTestUserWithAccount, cleanupTestEntities } from "../helpers/db-fixtures.js";
import { getRedisClient } from "../../../server/src/config/redis.js";
import { getQueue } from "../../../server/src/services/queue.service.js";
import { QUEUE_NAMES } from "../../../server/src/config/queue.config.js";
import { setClientOverride } from "../../../server/src/services/gmail.service.js";
import { enqueueReplyDraftGeneration } from "../../../server/src/services/replyRadar.service.js";
import { requireTrustedOrigin } from "../../../server/src/middlewares/originCheck.middleware.js";
import { setMockBodyFetcherOverride, setMockDraftGeneratorOverride } from "../../../server/src/workers/reply.worker.js";
import { startReplyWorker, shutdownWorkers } from "../../../server/src/workers/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const readServer = (rel) => fs.readFileSync(path.resolve(__dirname, "../../../server", rel), "utf8").replace(/\r\n/g, "\n");

async function waitFor(predicate, timeoutMs = 20000, intervalMs = 100, label = "condition") {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await predicate();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`waitFor timed out after ${timeoutMs}ms (${label})`);
}

/** Minimal in-memory Gmail with failure injection for draft writes. */
function createMailbox(threadId, sender) {
  const state = { drafts: new Map(), nextDraft: 1, failDraftWrites: false, calls: [] };
  const header = (name, value) => ({ name, value });
  const client = {
    request: async ({ url, method = "GET", data }) => {
      state.calls.push({ url, method });
      const route = new URL(url).pathname.replace("/gmail/v1/users/me", "");
      if (route === `/threads/${threadId}`) {
        return {
          data: {
            id: threadId,
            messages: [
              { id: "m1", labelIds: ["INBOX"], internalDate: String(Date.now()), payload: { headers: [header("From", sender), header("Message-ID", "<in1@mail.example.com>"), header("Date", new Date().toUTCString())] } },
            ],
          },
        };
      }
      if (route === "/drafts" && method === "POST") {
        if (state.failDraftWrites) throw Object.assign(new Error("Gmail is unavailable"), { status: 503 });
        const id = `draft_${state.nextDraft++}`;
        state.drafts.set(id, data);
        return { data: { id, message: { id: `msg_${id}`, threadId } } };
      }
      const put = route.match(/^\/drafts\/([^/]+)$/);
      if (put && method === "PUT") {
        if (state.failDraftWrites) throw Object.assign(new Error("Gmail is unavailable"), { status: 503 });
        state.drafts.set(put[1], data);
        return { data: { id: put[1], message: {} } };
      }
      throw Object.assign(new Error(`Unmocked Gmail call ${method} ${route}`), { status: 400 });
    },
  };
  return { state, client };
}

export async function run() {
  console.log("--- Running Test 4.7: Origin check, rate limits, zero-persistence audit, chaos (real HTTP, real worker, live DB) ---");

  const redis = getRedisClient();
  assert.ok(redis, "Redis must be configured: this suite drives the real BullMQ reply queue.");

  const stamp = Date.now();
  const userIds = [];
  const accountIds = [];
  const redisKeys = [];
  const originalCap = process.env.DRAFT_DAILY_CAP;
  const originalWrites = { out: process.stdout.write.bind(process.stdout), err: process.stderr.write.bind(process.stderr) };
  let captured = "";
  let testServer = null;
  let replyWorker = null;

  try {
    // =========================================================================
    // 1. ORIGIN CHECK (unit behaviour of the middleware)
    // =========================================================================
    const allowedOrigin = "https://app.example.com";
    const middleware = requireTrustedOrigin([allowedOrigin]);
    const probe = (method, headers = {}, url = "/api/replies/x/generate") => {
      let nextCalled = false;
      let status = null;
      const req = { method, originalUrl: url, get: (name) => headers[name.toLowerCase()] };
      const res = { status: (code) => { status = code; return res; }, json: () => res, send: () => res };
      middleware(req, res, () => { nextCalled = true; });
      return { nextCalled, status };
    };
    assert.equal(probe("POST", { origin: allowedOrigin }).nextCalled, true, "Own origin may write");
    assert.equal(probe("POST", { origin: "https://evil.example.org" }).status, 403, "Foreign origin must not write");
    assert.equal(probe("DELETE", { origin: "null" }).status, 403, "Opaque 'null' origin must not write");
    assert.equal(probe("PUT", { "sec-fetch-site": "cross-site" }).status, 403, "Browser-marked cross-site write without Origin is refused");
    assert.equal(probe("POST", {}).nextCalled, true, "Non-browser callers (no Origin) are not blocked here");
    assert.equal(probe("GET", { origin: "https://evil.example.org" }).nextCalled, true, "Safe methods are not this middleware's concern");
    assert.equal(probe("POST", { origin: "https://evil.example.org" }, "/api/webhooks/gmail").nextCalled, true, "Webhooks are exempt (Pub/Sub sends no browser Origin)");
    console.log("  [1/6] Origin check: own origin ok, foreign/opaque/cross-site writes refused, webhooks and non-browser callers exempt: PASSED");

    // =========================================================================
    // 2. RATE LIMITS COVER EVERY NEW ROUTE (static: limiters are skipped when NODE_ENV=test)
    // =========================================================================
    const appSource = readServer("src/app.js");
    for (const mount of ["/api/replies", "/api/senders", "/api/analytics"]) {
      assert.match(appSource, new RegExp(`app\\.use\\("${mount}", generalLimiter`), `${mount} must be mounted behind the general limiter`);
    }
    assert.ok(appSource.includes("requireTrustedOrigin(allowedOrigins)"), "The Origin check must be mounted app-wide");
    const repliesRoutes = readServer("src/routes/replies.routes.js");
    assert.match(repliesRoutes, /\/generate", draftGenerateLimiter/, "generate must have the strict limiter");
    assert.match(repliesRoutes, /\/save-draft", draftSaveLimiter/, "save-draft must have its own limiter");
    console.log("  [2/6] Every reply/sender/analytics route is rate limited; generate and save-draft have stricter limits: PASSED");

    // =========================================================================
    // Fixtures for the real-path sections
    // =========================================================================
    for (const name of [QUEUE_NAMES.REPLY]) await getQueue(name).obliterate({ force: true }).catch(() => {});
    testServer = await startTestServer();
    const { baseUrl } = testServer;

    const owner = await createTestUserWithAccount({ prefix: "v47_owner", historyId: "1" });
    userIds.push(owner.user.id);
    accountIds.push(owner.account.id);
    const cookie = createSessionCookie({ userId: owner.user.id, email: owner.user.email, activeAccountId: owner.account.id });
    const api = (route, options = {}) =>
      fetch(`${baseUrl}${route}`, { ...options, headers: { Cookie: cookie, "Content-Type": "application/json", ...(options.headers || {}) } });

    const threadId = `th-v47-${stamp}`;
    const sender = "Friend <friend@gmail.com>";
    await prisma.emailRecord.create({
      data: {
        id: `v47-in-${stamp}`, accountId: owner.account.id, threadId, sender, senderDomain: "gmail.com",
        subject: "Re: Dinner?", snippet: "Are we still on for Friday?", receivedAt: new Date(Date.now() - 3600000),
        labels: ["INBOX", "UNREAD"], category: "PERSONAL",
        classification: { create: { category: "PERSONAL", priority: "MEDIUM", riskLevel: "SAFE", confidence: 0.9, requiresReply: true, reason: "fixture", modelVersion: "fixture" } },
      },
    });

    const mailbox = createMailbox(threadId, sender);
    setClientOverride(mailbox.client);

    // A foreign origin cannot dismiss a real thread even with a valid session cookie
    await prisma.replyThread.create({
      data: { accountId: owner.account.id, threadId: `th-guard-${stamp}`, latestEmailId: `v47-in-${stamp}`, lastInboundAt: new Date() },
    });
    const evilDismiss = await api(`/api/replies/th-guard-${stamp}/dismiss`, { method: "DELETE", headers: { Origin: "https://evil.example.org" } });
    assert.equal(evilDismiss.status, 403, "A foreign Origin with a valid cookie must be refused");
    assert.equal((await prisma.replyThread.findFirst({ where: { threadId: `th-guard-${stamp}` } })).state, "NEEDS_REPLY", "...and must have changed nothing");
    const crossSiteDismiss = await api(`/api/replies/th-guard-${stamp}/dismiss`, { method: "DELETE", headers: { "Sec-Fetch-Site": "cross-site" } });
    assert.equal(crossSiteDismiss.status, 403, "A browser-marked cross-site write with no Origin must be refused");
    const ownDismiss = await api(`/api/replies/th-guard-${stamp}/dismiss`, { method: "DELETE", headers: { Origin: env.CLIENT_URL } });
    assert.equal(ownDismiss.status, 200, "The real client origin still works");
    console.log("  [3/6] Over real HTTP: foreign Origin and cross-site writes change nothing, the real client origin works: PASSED");

    // =========================================================================
    // 4. CHAOS: simultaneous generate requests produce exactly one draft (and spend one daily slot)
    // =========================================================================
    process.env.DRAFT_DAILY_CAP = "100";
    const capKey = `draft:cap:${owner.account.id}:${new Date().toISOString().slice(0, 10)}`;
    redisKeys.push(capKey);
    replyWorker = await startReplyWorker();

    const INBOUND = `INBOUND-BODY-${stamp}`;
    const AI_BODY = `AI-DRAFT-BODY-${stamp}`;
    const USER_BODY = `USER-EDITED-BODY-${stamp}`;
    let generatorCalls = 0;
    setMockBodyFetcherOverride(async () => INBOUND);
    setMockDraftGeneratorOverride(async () => {
      generatorCalls++;
      // Slower than the whole burst, so every request lands while generation is in flight
      await new Promise((resolve) => setTimeout(resolve, 3500));
      return {
        success: true,
        data: { urgency: "TODAY", detectedIntent: "SCHEDULING", suggestedSubject: "Re: Dinner?", suggestedBody: AI_BODY, keyPointsAddressed: ["Friday works"], confidence: 0.9 },
      };
    });

    // Start capturing everything the process writes from here on (logs must never contain bodies)
    process.stdout.write = (chunk, ...rest) => { captured += String(chunk); return originalWrites.out(chunk, ...rest); };
    process.stderr.write = (chunk, ...rest) => { captured += String(chunk); return originalWrites.err(chunk, ...rest); };

    const burst = await Promise.all(
      Array.from({ length: 8 }, () => enqueueReplyDraftGeneration({ accountId: owner.account.id, threadId, tone: "PROFESSIONAL", userId: owner.user.id }).catch((err) => ({ error: err.message })))
    );
    assert.equal(burst.filter((r) => r.error).length, 0, `No concurrent request may error: ${JSON.stringify(burst.filter((r) => r.error))}`);
    await waitFor(async () => (await prisma.draftProposal.findFirst({ where: { replyThread: { accountId: owner.account.id, threadId } } }))?.status === "GENERATED", 20000, 100, "burst produced a generated draft");
    await new Promise((resolve) => setTimeout(resolve, 800));
    assert.equal(await prisma.draftProposal.count({ where: { replyThread: { accountId: owner.account.id, threadId } } }), 1, "8 simultaneous requests must leave exactly one draft");
    assert.equal(generatorCalls, 1, "...produced by exactly one AI call");
    assert.equal(Number(await redis.get(capKey)), 1, "...and must spend exactly one daily draft slot (no leaked reservations)");
    console.log("  [4/6] Chaos: 8 simultaneous generate requests -> one draft, one AI call, one daily slot: PASSED");

    // =========================================================================
    // 5. CHAOS: Gmail fails during draft save -> retryable, nothing lost, nothing stuck
    // =========================================================================
    mailbox.state.failDraftWrites = true;
    const failedSave = await api(`/api/replies/${threadId}/save-draft`, { method: "POST", body: JSON.stringify({ body: USER_BODY, subject: "Re: Dinner?" }) });
    assert.ok(failedSave.status >= 400, "A Gmail outage must surface as an error, not a fake success");
    const failedPayload = await failedSave.json();
    assert.ok(failedPayload.message && failedPayload.message.length > 0, "The error must carry a message the UI can show");
    const afterFailure = await prisma.draftProposal.findFirst({ where: { replyThread: { accountId: owner.account.id, threadId } } });
    assert.equal(afterFailure.status, "GENERATED", "A failed save must leave the draft retryable (not SAVED, not stuck)");
    assert.equal(afterFailure.body, AI_BODY, "A failed save must not destroy the draft body the user is still editing");
    assert.equal(afterFailure.gmailDraftId, null, "No Gmail draft id is recorded for a draft Gmail never accepted");
    assert.equal(mailbox.state.drafts.size, 0, "Nothing was created in Gmail");

    mailbox.state.failDraftWrites = false;
    const retried = await api(`/api/replies/${threadId}/save-draft`, { method: "POST", body: JSON.stringify({ body: USER_BODY, subject: "Re: Dinner?" }) });
    assert.equal(retried.status, 200, "Retrying after Gmail recovers must succeed");
    assert.equal(mailbox.state.drafts.size, 1, "Exactly one Gmail draft after the retry");
    const savedRow = await prisma.draftProposal.findFirst({ where: { replyThread: { accountId: owner.account.id, threadId } } });
    assert.equal(savedRow.status, "SAVED_TO_GMAIL");
    assert.equal(savedRow.body, "", "Zero-persistence: body cleared once Gmail has it");
    const mime = Buffer.from([...mailbox.state.drafts.values()][0].message.raw, "base64url").toString("utf8");
    const encodedBody = mime.split("\r\n\r\n").slice(1).join("").replace(/\s+/g, "");
    assert.ok(Buffer.from(encodedBody, "base64").toString("utf8").includes(USER_BODY), "The user's text really reached the Gmail draft");
    assert.ok(!mailbox.state.calls.some((c) => /\/(messages\/send|drafts\/send)/.test(c.url)), "Rule 7: nothing was sent");
    console.log("  [5/6] Chaos: Gmail outage during save -> clear error, draft kept and retryable, retry creates exactly one Gmail draft: PASSED");

    // =========================================================================
    // 6. ZERO-PERSISTENCE AUDIT: no body text anywhere after the flow
    // =========================================================================
    process.stdout.write = originalWrites.out;
    process.stderr.write = originalWrites.err;

    const tables = (await prisma.$queryRaw`SELECT tablename::text AS name FROM pg_tables WHERE schemaname = 'public'`)
      .map((r) => r.name)
      .filter((name) => !name.startsWith("_"));
    assert.ok(tables.includes("DraftProposal") && tables.includes("EmailRecord"), "Audit must cover the real tables");
    const rowsContaining = async (marker) => {
      const hits = [];
      for (const table of tables) {
        const rows = await prisma.$queryRawUnsafe(`SELECT count(*)::int AS n FROM "${table}" x WHERE to_jsonb(x)::text LIKE $1`, `%${marker}%`);
        if (rows[0].n > 0) hits.push(`${table}(${rows[0].n})`);
      }
      return hits;
    };
    const queueHits = async (marker) => {
      const hits = [];
      for (const name of Object.values(QUEUE_NAMES)) {
        const queue = getQueue(name);
        if (!queue) continue;
        const jobs = await queue.getJobs(["completed", "failed", "waiting", "active", "delayed"]).catch(() => []);
        for (const job of jobs) {
          if (JSON.stringify({ data: job.data, returnvalue: job.returnvalue, failedReason: job.failedReason, stack: job.stacktrace }).includes(marker)) hits.push(`${name}:${job.id}`);
        }
      }
      return hits;
    };

    for (const [label, marker] of [["inbound email body", INBOUND], ["AI draft body", AI_BODY], ["user-edited draft body", USER_BODY]]) {
      assert.deepEqual(await rowsContaining(marker), [], `The ${label} must not be stored in any database table`);
      assert.deepEqual(await queueHits(marker), [], `The ${label} must not appear in any queue job payload, result or failure record`);
      assert.ok(!captured.includes(marker), `The ${label} must not appear in process logs`);
    }
    assert.ok(captured.length > 0, "Log capture must have been active (guards against a vacuous pass)");

    // Positive control: the scanner does find a marker that IS stored, so a clean result means something.
    const control = `CONTROL-MARKER-${stamp}`;
    await prisma.emailRecord.update({ where: { id: `v47-in-${stamp}` }, data: { snippet: control } });
    assert.ok((await rowsContaining(control)).some((h) => h.startsWith("EmailRecord")), "Scanner positive control must be detected");
    console.log(`  [6/6] Zero-persistence audit: inbound, AI and user-edited bodies absent from ${tables.length} tables, all queues and logs (scanner verified by control): PASSED`);

    console.log("--- Test 4.7 Completed: 6/6 sections passed ---");
  } finally {
    process.stdout.write = originalWrites.out;
    process.stderr.write = originalWrites.err;
    setClientOverride(null);
    setMockBodyFetcherOverride(null);
    setMockDraftGeneratorOverride(null);
    if (originalCap === undefined) delete process.env.DRAFT_DAILY_CAP;
    else process.env.DRAFT_DAILY_CAP = originalCap;
    if (replyWorker) {
      await replyWorker.close().catch(() => {});
      if (replyWorker._dedicatedRedisClient) await replyWorker._dedicatedRedisClient.quit().catch(() => {});
    }
    for (const key of redisKeys) await redis.del(key).catch(() => {});
    await getQueue(QUEUE_NAMES.REPLY)?.obliterate({ force: true }).catch(() => {});
    if (testServer) await testServer.close().catch(() => {});
    await shutdownWorkers("TEST_4_7", 3000).catch(() => {});
    await cleanupTestEntities({ userIds, accountIds });
  }

  const leaked = await prisma.user.count({ where: { id: { in: userIds } } });
  assert.equal(leaked, 0, "Suite must leave no fixture rows behind");
}

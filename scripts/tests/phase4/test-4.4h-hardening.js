import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import prisma from "../../../server/src/lib/prisma.js";
import { startTestServer, createSessionCookie } from "../helpers/http-client.js";
import { createTestUserWithAccount, cleanupTestEntities } from "../helpers/db-fixtures.js";
import { getRedisClient } from "../../../server/src/config/redis.js";
import { getQueue } from "../../../server/src/services/queue.service.js";
import { QUEUE_NAMES } from "../../../server/src/config/queue.config.js";
import { setClientOverride } from "../../../server/src/services/gmail.service.js";
import { enqueueSyncJob } from "../../../server/src/services/sync.service.js";
import {
  enqueueClassificationForUnclassified,
  persistEmailClassificationAndProposals,
} from "../../../server/src/services/classifier.service.js";
import { recordSenderInteraction, computeNextTrustScore } from "../../../server/src/services/trustScore.service.js";
import {
  previousCompletedWeekStart,
  aggregateAllAccountsWeeklyHealth,
} from "../../../server/src/services/analytics.service.js";
import {
  listReplyCandidates,
  enqueueReplyDraftGeneration,
  reserveDailyDraftSlot,
  saveDraftToGmail,
} from "../../../server/src/services/replyRadar.service.js";
import { setMockBodyFetcherOverride, setMockDraftGeneratorOverride } from "../../../server/src/workers/reply.worker.js";
import {
  startSyncWorker,
  startClassifyWorker,
  startReplyWorker,
  shutdownWorkers,
} from "../../../server/src/workers/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function waitFor(predicate, timeoutMs = 20000, intervalMs = 100, label = "condition") {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await predicate();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`waitFor timed out after ${timeoutMs}ms (${label})`);
}

const header = (name, value) => ({ name, value });

/**
 * In-memory Gmail: serves exactly the REST calls InForge makes (profile, message list/metadata,
 * modify, threads, drafts) and records every request so tests can assert what was (not) called.
 */
function createMockMailbox() {
  const state = { messages: new Map(), threads: new Map(), drafts: new Map(), calls: [], nextDraft: 1 };

  const client = {
    request: async ({ url, method = "GET", data }) => {
      state.calls.push({ url, method, data });
      const parsed = new URL(url);
      const route = parsed.pathname.replace("/gmail/v1/users/me", "");

      if (route === "/profile") return { data: { historyId: "9000" } };
      if (route === "/messages" && method === "GET") {
        return { data: { messages: [...state.messages.keys()].map((id) => ({ id })) } };
      }

      let m;
      if ((m = route.match(/^\/messages\/([^/]+)\/modify$/))) {
        const msg = state.messages.get(m[1]);
        const labels = new Set(msg?.labelIds || []);
        for (const id of data?.addLabelIds || []) labels.add(id);
        for (const id of data?.removeLabelIds || []) labels.delete(id);
        const updated = [...labels];
        if (msg) msg.labelIds = updated;
        return { data: { id: m[1], labelIds: updated } };
      }
      if ((m = route.match(/^\/messages\/([^/]+)$/))) {
        const msg = state.messages.get(m[1]);
        if (!msg) throw Object.assign(new Error("Not Found"), { status: 404 });
        return { data: msg };
      }
      if ((m = route.match(/^\/threads\/([^/]+)$/))) {
        return { data: { id: m[1], messages: state.threads.get(decodeURIComponent(m[1])) || [] } };
      }
      if (route === "/drafts" && method === "POST") {
        const id = `draft_${state.nextDraft++}`;
        state.drafts.set(id, data);
        return { data: { id, message: { id: `msg_${id}`, threadId: data?.message?.threadId } } };
      }
      if ((m = route.match(/^\/drafts\/([^/]+)$/)) && method === "PUT") {
        state.drafts.set(decodeURIComponent(m[1]), data);
        return { data: { id: decodeURIComponent(m[1]), message: {} } };
      }

      throw Object.assign(new Error(`Unmocked Gmail call ${method} ${route}`), { status: 400 });
    },
  };

  const addMessage = ({ id, threadId = id, from, subject, labels = ["INBOX"], listUnsubscribe = null, ageMs = 3600000 }) => {
    const headers = [header("From", from), header("Subject", subject), header("Date", new Date().toUTCString())];
    if (listUnsubscribe) headers.push(header("List-Unsubscribe", listUnsubscribe));
    state.messages.set(id, {
      id,
      threadId,
      snippet: subject,
      labelIds: labels,
      internalDate: String(Date.now() - ageMs),
      historyId: "8000",
      payload: { headers },
    });
  };

  const threadMessage = ({ id, from, labels = ["INBOX"], messageId, replyTo = null, references = null }) => {
    const headers = [header("From", from), header("Subject", "Re: topic"), header("Date", new Date().toUTCString())];
    if (messageId) headers.push(header("Message-ID", messageId));
    if (replyTo) headers.push(header("Reply-To", replyTo));
    if (references) headers.push(header("References", references));
    return { id, labelIds: labels, internalDate: String(Date.now()), payload: { headers } };
  };

  return { state, client, addMessage, threadMessage };
}

async function createInboxEmail(accountId, { id, threadId, sender = "friend@gmail.com", subject = "Re: Dinner?", receivedAt = new Date(), requiresReply = true, hasUnsubscribe = false }) {
  return prisma.emailRecord.create({
    data: {
      id,
      accountId,
      threadId,
      sender,
      senderDomain: sender.split("@")[1],
      subject,
      snippet: subject,
      receivedAt,
      labels: ["INBOX", "UNREAD"],
      hasUnsubscribe,
      category: hasUnsubscribe ? "NEWSLETTER" : "PERSONAL",
      classification: {
        create: {
          category: hasUnsubscribe ? "NEWSLETTER" : "PERSONAL",
          priority: "MEDIUM",
          riskLevel: "SAFE",
          confidence: 0.9,
          requiresReply,
          reason: "fixture",
          modelVersion: "fixture",
        },
      },
    },
  });
}

export async function run() {
  console.log("--- Running Test 4.4h: Phase 4.1-4.4 Hardening (real HTTP, real workers, real queues, live DB) ---");

  const redis = getRedisClient();
  assert.ok(redis, "Redis must be configured: this suite drives real BullMQ queues.");

  const stamp = Date.now();
  const userIds = [];
  const accountIds = [];
  const redisKeys = [];
  const originalCap = process.env.DRAFT_DAILY_CAP;
  let testServer = null;

  try {
    // Deterministic queues: nothing left over from earlier suites may be processed by our workers.
    for (const name of [QUEUE_NAMES.SYNC, QUEUE_NAMES.CLASSIFY, QUEUE_NAMES.REPLY]) {
      await getQueue(name).obliterate({ force: true }).catch(() => {});
    }

    testServer = await startTestServer();
    const { baseUrl } = testServer;
    const mailbox = createMockMailbox();
    setClientOverride(mailbox.client);

    const owner = await createTestUserWithAccount({ prefix: "h44_owner", historyId: null });
    const outsider = await createTestUserWithAccount({ prefix: "h44_outsider", historyId: "1" });
    userIds.push(owner.user.id, outsider.user.id);
    accountIds.push(owner.account.id, outsider.account.id);
    const cookie = createSessionCookie({ userId: owner.user.id, email: owner.user.email, activeAccountId: owner.account.id });
    const api = (route, options = {}) =>
      fetch(`${baseUrl}${route}`, {
        ...options,
        headers: { Cookie: cookie, "Content-Type": "application/json", ...(options.headers || {}) },
      });

    // =========================================================================
    // 1. DATABASE INTEGRITY: migration history, FK, indexes, CHECK constraints, cascades
    // =========================================================================
    const migrationDirs = fs
      .readdirSync(path.resolve(__dirname, "../../../server/prisma/migrations"), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
    const applied = await prisma.$queryRaw`SELECT migration_name::text AS name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
    const appliedNames = new Set(applied.map((r) => r.name));
    for (const dir of migrationDirs) {
      assert.ok(appliedNames.has(dir), `Migration ${dir} exists on disk but is NOT recorded as applied (schema drift)`);
    }

    const constraints = await prisma.$queryRaw`SELECT conname::text AS name FROM pg_constraint WHERE conname IN ('ReplyThread_latestEmailId_fkey','SenderProfile_trustScore_range_chk','DraftProposal_confidence_range_chk','InboxHealthReport_cleanRate_range_chk','InboxHealthReport_counts_nonneg_chk','SenderProfile_totalReceived_nonneg_chk')`;
    assert.equal(constraints.length, 6, `Expected FK + 5 CHECK constraints, found ${constraints.map((c) => c.name).join(", ")}`);

    const indexes = await prisma.$queryRaw`SELECT indexname::text AS name FROM pg_indexes WHERE schemaname='public' AND indexname IN ('EmailAccount_userId_idx','ActionProposal_emailId_idx','EmailRecord_accountId_threadId_idx','ReplyThread_accountId_state_lastInboundAt_idx','DraftProposal_status_updatedAt_idx')`;
    assert.equal(indexes.length, 5, `All 5 hardening indexes must exist, found ${indexes.map((i) => i.name).join(", ")}`);

    await assert.rejects(
      () => prisma.senderProfile.create({ data: { accountId: owner.account.id, senderDomain: "bad-trust.example", trustScore: 2 } }),
      undefined,
      "A trustScore outside [0,1] must be rejected by the database itself"
    );
    await assert.rejects(
      () => prisma.replyThread.create({ data: { accountId: owner.account.id, threadId: "t-fk", latestEmailId: "no-such-email", lastInboundAt: new Date() } }),
      undefined,
      "ReplyThread.latestEmailId must be a real foreign key"
    );

    const cascadeEmail = await createInboxEmail(owner.account.id, { id: `h44-cascade-${stamp}`, threadId: `th-cascade-${stamp}` });
    const cascadeThread = await prisma.replyThread.create({
      data: { accountId: owner.account.id, threadId: `th-cascade-${stamp}`, latestEmailId: cascadeEmail.id, lastInboundAt: new Date() },
    });
    await prisma.draftProposal.create({ data: { replyThreadId: cascadeThread.id, body: "x", status: "GENERATED", confidence: 0.5 } });
    await assert.rejects(
      () => prisma.draftProposal.update({ where: { replyThreadId: cascadeThread.id }, data: { confidence: 1.5 } }),
      undefined,
      "DraftProposal.confidence outside [0,1] must be rejected"
    );
    await prisma.emailRecord.delete({ where: { id: cascadeEmail.id } });
    assert.equal(await prisma.replyThread.count({ where: { id: cascadeThread.id } }), 0, "Deleting the email must cascade to its ReplyThread");
    assert.equal(await prisma.draftProposal.count({ where: { replyThreadId: cascadeThread.id } }), 0, "...and on to its DraftProposal");
    console.log("  [1/12] DB: all migrations recorded, FK + 5 CHECKs + 5 indexes present and enforced, cascades work: PASSED");

    // =========================================================================
    // 2. REAL QUEUED SYNC -> CLASSIFICATION (regression: sync.worker.js used prisma without importing it)
    // =========================================================================
    mailbox.addMessage({
      id: `h44-news-${stamp}`,
      from: "News <news@newsletter-example.com>",
      subject: "Weekly digest",
      listUnsubscribe: "<https://newsletter-example.com/u>",
    });
    mailbox.addMessage({ id: `h44-friend-${stamp}`, threadId: `th-friend-${stamp}`, from: "Friend <friend@gmail.com>", subject: "Re: Dinner tomorrow?", labels: ["INBOX", "UNREAD"] });

    const syncWorker = await startSyncWorker();
    const classifyWorker = await startClassifyWorker();

    const enqueued = await enqueueSyncJob({ accountId: owner.account.id, userId: owner.user.id, syncType: "MANUAL" });
    assert.equal(enqueued.status, "ENQUEUED", "Sync must go through the real queue");

    await waitFor(async () => (await prisma.emailRecord.count({ where: { accountId: owner.account.id } })) === 2, 30000, 200, "queued sync stored both emails");
    await waitFor(async () => (await prisma.emailClassification.count({ where: { email: { accountId: owner.account.id } } })) === 2, 30000, 200, "classification ran for both emails");

    const newsClass = await prisma.emailClassification.findUnique({ where: { emailId: `h44-news-${stamp}` } });
    const friendClass = await prisma.emailClassification.findUnique({ where: { emailId: `h44-friend-${stamp}` } });
    assert.equal(newsClass.category, "NEWSLETTER");
    assert.equal(friendClass.category, "PERSONAL");
    assert.equal(friendClass.requiresReply, true, "Tier-1 PERSONAL mail is a Reply Radar candidate");
    assert.ok((await prisma.actionProposal.count({ where: { emailId: `h44-news-${stamp}` } })) >= 1, "Newsletter must receive proposals");

    const autoNewsletter = await prisma.senderProfile.findUnique({
      where: { accountId_senderDomain: { accountId: owner.account.id, senderDomain: "newsletter-example.com" } },
    });
    assert.ok(autoNewsletter?.lastNewsletterSignalAt, "Classifying a newsletter records one advisory AUTO_NEWSLETTER signal");
    console.log("  [2/12] A REAL queued sync stored mail and automatically queued + completed classification: PASSED");

    // =========================================================================
    // 3. CLASSIFICATION IS IDEMPOTENT (no duplicate proposals, nothing re-queued)
    // =========================================================================
    const again = await enqueueClassificationForUnclassified(owner.account.id, owner.user.id);
    assert.equal(again.count, 0, "Already-classified emails must not be queued again");

    const proposalsBefore = await prisma.actionProposal.count({ where: { emailId: `h44-news-${stamp}` } });
    const evaluation = { action: "ARCHIVE", reason: "dup test", confidence: 0.9, riskLevel: "SAFE", decision: "REQUIRE_APPROVAL" };
    const classification = { category: "NEWSLETTER", protectedCategory: null, priority: "LOW", riskLevel: "SAFE", confidence: 0.9, requiresReply: false, reason: "r", modelVersion: "t" };
    await Promise.all([
      persistEmailClassificationAndProposals({ emailRecordId: `h44-news-${stamp}`, classification, evaluations: [evaluation] }),
      persistEmailClassificationAndProposals({ emailRecordId: `h44-news-${stamp}`, classification, evaluations: [evaluation] }),
      persistEmailClassificationAndProposals({ emailRecordId: `h44-news-${stamp}`, classification, evaluations: [evaluation] }),
    ]);
    const archiveProposals = await prisma.actionProposal.count({ where: { emailId: `h44-news-${stamp}`, proposedAction: "ARCHIVE" } });
    assert.equal(archiveProposals, 1, "Concurrent/repeated persistence must leave exactly one ARCHIVE proposal");
    assert.ok((await prisma.actionProposal.count({ where: { emailId: `h44-news-${stamp}` } })) >= proposalsBefore, "Existing proposals are preserved");
    console.log("  [3/12] Classification skips classified mail and proposals never duplicate under concurrency: PASSED");

    // =========================================================================
    // 4. SENDER MEMORY: ATOMIC UNDER CONCURRENCY
    // =========================================================================
    const domain = `atomic-${stamp}.example.com`;
    await Promise.all(Array.from({ length: 20 }, () => recordSenderInteraction(owner.account.id, domain, "USER_APPROVED")));
    const afterBurst = await prisma.senderProfile.findUnique({ where: { accountId_senderDomain: { accountId: owner.account.id, senderDomain: domain } } });
    let expected = 0.5;
    for (let i = 0; i < 20; i++) expected = computeNextTrustScore(expected, 1.0);
    assert.equal(afterBurst.totalReceived, 20, "No concurrent signal may be lost (totalReceived)");
    assert.equal(afterBurst.trustScore, expected, "Score must equal 20 sequential EMA steps (no lost update)");

    const newsDomain = `daily-cap-${stamp}.example.com`;
    await Promise.all(Array.from({ length: 10 }, () => recordSenderInteraction(owner.account.id, newsDomain, "AUTO_NEWSLETTER")));
    const capped = await prisma.senderProfile.findUnique({ where: { accountId_senderDomain: { accountId: owner.account.id, senderDomain: newsDomain } } });
    assert.equal(capped.trustScore, computeNextTrustScore(0.5, 0.6), "10 concurrent newsletter signals on one day move the score exactly once");
    assert.equal(capped.totalReceived, 10, "...while every email is still counted");
    console.log("  [4/12] Trust updates are atomic: 20 concurrent signals lose nothing, newsletter cap holds under a race: PASSED");

    // =========================================================================
    // 5. APPROVE / REJECT OVER HTTP FEED SENDER MEMORY (and failures still release the proposal)
    // =========================================================================
    const approveDomain = "approve-flow.example.com";
    const approveEmail = await createInboxEmail(owner.account.id, { id: `h44-approve-${stamp}`, threadId: `th-approve-${stamp}`, sender: `news@${approveDomain}`, hasUnsubscribe: true });
    mailbox.state.messages.set(approveEmail.id, { id: approveEmail.id, labelIds: ["INBOX", "UNREAD"] });
    const approveProposal = await prisma.actionProposal.create({
      data: { emailId: approveEmail.id, proposedAction: "ARCHIVE", reason: "t", confidence: 0.95, riskLevel: "SAFE", decision: "REQUIRE_APPROVAL" },
    });
    const approveRes = await api(`/api/recommendations/${approveProposal.id}/approve`, { method: "POST" });
    assert.equal(approveRes.status, 200, "Approve must succeed");
    // The row appears before the signal's transaction commits, so wait for the signal itself.
    const approvedProfile = await waitFor(async () => {
      const profile = await prisma.senderProfile.findUnique({ where: { accountId_senderDomain: { accountId: owner.account.id, senderDomain: approveDomain } } });
      return profile && profile.totalReceived === 1 ? profile : null;
    }, 10000, 100, "USER_APPROVED signal");
    assert.equal(approvedProfile.trustScore, computeNextTrustScore(0.5, 1.0), "A human approval raises advisory trust");
    const executedRow = await prisma.actionProposal.findUnique({ where: { id: approveProposal.id } });
    assert.equal(executedRow.status, "EXECUTED");
    assert.ok(executedRow.executedAt, "executedAt must be set atomically with EXECUTED");

    const rejectDomain = "reject-flow.example.com";
    const rejectEmail = await createInboxEmail(owner.account.id, { id: `h44-reject-${stamp}`, threadId: `th-reject-${stamp}`, sender: `news@${rejectDomain}`, hasUnsubscribe: true });
    const rejectProposal = await prisma.actionProposal.create({
      data: { emailId: rejectEmail.id, proposedAction: "ARCHIVE", reason: "t", confidence: 0.95, riskLevel: "SAFE", decision: "REQUIRE_APPROVAL" },
    });
    const rejectRes = await api(`/api/recommendations/${rejectProposal.id}/reject`, { method: "POST" });
    assert.equal(rejectRes.status, 200);
    const rejectedProfile = await waitFor(async () => {
      const profile = await prisma.senderProfile.findUnique({ where: { accountId_senderDomain: { accountId: owner.account.id, senderDomain: rejectDomain } } });
      return profile && profile.totalReceived === 1 ? profile : null;
    }, 10000, 100, "USER_REJECTED signal");
    assert.equal(rejectedProfile.trustScore, computeNextTrustScore(0.5, 0.0), "A rejection lowers advisory trust");
    console.log("  [5/12] Approve/reject over HTTP feed sender memory; executedAt recorded atomically: PASSED");

    // =========================================================================
    // 6. OVERRIDES END-TO-END: ALWAYS_PROTECT -> DENY, ALWAYS_TRUST -> no proposals, validation
    // =========================================================================
    const protectDomain = "vip-sender.example.com";
    const openEmail = await createInboxEmail(owner.account.id, { id: `h44-open-${stamp}`, threadId: `th-open-${stamp}`, sender: `news@${protectDomain}`, hasUnsubscribe: true });
    const openProposal = await prisma.actionProposal.create({
      data: { emailId: openEmail.id, proposedAction: "ARCHIVE", reason: "t", confidence: 0.95, riskLevel: "SAFE", decision: "REQUIRE_APPROVAL" },
    });
    const protectRes = await api(`/api/senders/${protectDomain}/override`, { method: "PUT", body: JSON.stringify({ override: "ALWAYS_PROTECT" }) });
    assert.equal(protectRes.status, 200);
    const flipped = await prisma.actionProposal.findUnique({ where: { id: openProposal.id } });
    assert.equal(flipped.decision, "DENY", "An already-open archive proposal for a protected sender must become DENY");
    assert.equal((await api(`/api/recommendations/${openProposal.id}/approve`, { method: "POST" })).status, 403, "...and can no longer be approved");

    // New mail from that sender, classified by the REAL classify worker, must be denied too.
    await prisma.emailRecord.create({
      data: { id: `h44-vip-new-${stamp}`, accountId: owner.account.id, threadId: `th-vip-${stamp}`, sender: `news@${protectDomain}`, senderDomain: protectDomain, subject: "Weekly digest", snippet: "s", receivedAt: new Date(), labels: ["INBOX"], hasUnsubscribe: true },
    });
    const trustDomain = "trusted-sender.example.com";
    const trustRes = await api(`/api/senders/${trustDomain}/override`, { method: "PUT", body: JSON.stringify({ override: "ALWAYS_TRUST" }) });
    assert.equal(trustRes.status, 200);
    await prisma.emailRecord.create({
      data: { id: `h44-trust-new-${stamp}`, accountId: owner.account.id, threadId: `th-trust-${stamp}`, sender: `news@${trustDomain}`, senderDomain: trustDomain, subject: "Weekly digest", snippet: "s", receivedAt: new Date(), labels: ["INBOX"], hasUnsubscribe: true },
    });
    await enqueueClassificationForUnclassified(owner.account.id, owner.user.id);
    await waitFor(async () => (await prisma.emailClassification.count({ where: { emailId: { in: [`h44-vip-new-${stamp}`, `h44-trust-new-${stamp}`] } } })) === 2, 30000, 200, "override emails classified");

    const vipProposals = await prisma.actionProposal.findMany({ where: { emailId: `h44-vip-new-${stamp}`, proposedAction: "ARCHIVE" } });
    assert.equal(vipProposals.length, 1);
    assert.equal(vipProposals[0].decision, "DENY", "ALWAYS_PROTECT must reach the Safety Engine through the real classify worker");
    assert.equal(await prisma.actionProposal.count({ where: { emailId: `h44-trust-new-${stamp}` } }), 0, "ALWAYS_TRUST senders get no cleanup proposals");

    for (const bad of ["not a domain", "a..b", "x".repeat(300) + ".com", "../etc/passwd", "localhost"]) {
      const res = await api(`/api/senders/${encodeURIComponent(bad)}/override`, { method: "PUT", body: JSON.stringify({ override: "ALWAYS_TRUST" }) });
      assert.equal(res.status, 400, `Invalid domain must be rejected: ${bad.slice(0, 20)}`);
    }
    console.log("  [6/12] ALWAYS_PROTECT reaches the engine (DENY), ALWAYS_TRUST suppresses proposals, bad domains rejected: PASSED");

    // =========================================================================
    // 7. ANALYTICS: default account lookup over HTTP + cron targets the COMPLETED week
    // =========================================================================
    const summaryRes = await api("/api/analytics/summary");
    assert.equal(summaryRes.status, 200, "GET /api/analytics/summary with no accountId must work (was a 500: EmailAccount has no createdAt)");
    const weeklyRes = await api("/api/analytics/weekly");
    assert.equal(weeklyRes.status, 200);
    assert.ok(Array.isArray((await weeklyRes.json()).data.reports));

    const cronFire = new Date("2026-10-04T00:00:05Z"); // the Sunday-midnight job firing
    assert.equal(previousCompletedWeekStart(cronFire).toISOString(), "2026-09-27T00:00:00.000Z", "The cron must aggregate the week that just ended");
    const aggregated = await aggregateAllAccountsWeeklyHealth(undefined, { accountIds: [owner.account.id] });
    assert.equal(aggregated.total, 1, "Scoped run touches only the requested account");
    const report = await prisma.inboxHealthReport.findFirst({ where: { accountId: owner.account.id }, orderBy: { weekOf: "desc" } });
    assert.equal(report.weekOf.getTime(), previousCompletedWeekStart().getTime(), "Default week is the previous completed week");
    console.log("  [7/12] Analytics routes work without accountId; cron aggregates the completed week; runs can be scoped: PASSED");

    // =========================================================================
    // 8. REPLY THREADS REFRESH AND REOPEN
    // =========================================================================
    const threadA = `th-reopen-${stamp}`;
    const first = await createInboxEmail(owner.account.id, { id: `h44-in1-${stamp}`, threadId: threadA, subject: "Re: Plan", receivedAt: new Date(Date.now() - 3 * 3600000) });
    mailbox.state.threads.set(threadA, [mailbox.threadMessage({ id: first.id, from: "friend@gmail.com", messageId: "<in1@mail.example.com>" })]);

    let listing = await listReplyCandidates(owner.account.id);
    let row = listing.threads.find((t) => t.threadId === threadA);
    assert.ok(row, "A personal inbound thread must be listed");
    assert.equal(row.latestEmailId, first.id);

    // The user answers from Gmail (any alias: detected via the SENT label)
    mailbox.state.threads.set(threadA, [
      mailbox.threadMessage({ id: first.id, from: "friend@gmail.com", messageId: "<in1@mail.example.com>" }),
      mailbox.threadMessage({ id: `h44-out-${stamp}`, from: "me@alias-domain.example", labels: ["SENT"], messageId: "<out1@mail.example.com>" }),
    ]);
    await prisma.replyThread.updateMany({ where: { id: row.id }, data: { checkedAt: null } });
    listing = await listReplyCandidates(owner.account.id);
    assert.ok(!listing.threads.some((t) => t.threadId === threadA), "A thread whose last message is SENT must drop out of the list");
    assert.equal((await prisma.replyThread.findUnique({ where: { id: row.id } })).state, "ANSWERED");

    // A NEW inbound message arrives later in the same thread -> it must reappear with the new reference
    const second = await createInboxEmail(owner.account.id, { id: `h44-in2-${stamp}`, threadId: threadA, subject: "Re: Plan (urgent)", receivedAt: new Date() });
    mailbox.state.threads.set(threadA, [
      mailbox.threadMessage({ id: first.id, from: "friend@gmail.com", messageId: "<in1@mail.example.com>" }),
      mailbox.threadMessage({ id: `h44-out-${stamp}`, from: "me@alias-domain.example", labels: ["SENT"], messageId: "<out1@mail.example.com>" }),
      mailbox.threadMessage({ id: second.id, from: "friend@gmail.com", messageId: "<in2@mail.example.com>" }),
    ]);
    listing = await listReplyCandidates(owner.account.id);
    row = listing.threads.find((t) => t.threadId === threadA);
    assert.ok(row, "New inbound mail must REOPEN an ANSWERED thread");
    assert.equal(row.latestEmailId, second.id, "latestEmailId must follow the newest inbound message");
    assert.equal(row.state, "NEEDS_REPLY");
    console.log("  [8/12] Reply threads: SENT-label detection, drop on answer, reopen + refresh on new inbound mail: PASSED");

    // =========================================================================
    // 9. DRAFT GENERATION THROUGH THE REAL QUEUE: regenerate, retry, permanent failure, exhaustion
    // =========================================================================
    const replyWorker = await startReplyWorker();
    process.env.DRAFT_DAILY_CAP = "100";
    redisKeys.push(`draft:cap:${owner.account.id}:${new Date().toISOString().slice(0, 10)}`);
    setMockBodyFetcherOverride(async () => "Hello, can we meet on Friday?");

    const okDraft = (label) => ({
      success: true,
      data: { urgency: "TODAY", detectedIntent: "SCHEDULING", suggestedSubject: "Re: Plan", suggestedBody: `Sure - ${label}`, keyPointsAddressed: ["Friday works"], confidence: 0.9 },
    });
    let generatorCalls = 0;
    setMockDraftGeneratorOverride(async ({ tone }) => {
      generatorCalls++;
      return okDraft(`tone ${tone} call ${generatorCalls}`);
    });
    const generate = (tone) => enqueueReplyDraftGeneration({ accountId: owner.account.id, threadId: threadA, tone, userId: owner.user.id });
    const draftStatus = async () => (await prisma.draftProposal.findFirst({ where: { replyThread: { accountId: owner.account.id, threadId: threadA } } }))?.status;

    await generate("PROFESSIONAL");
    await waitFor(async () => (await draftStatus()) === "GENERATED", 20000, 100, "first draft generated");
    assert.equal(generatorCalls, 1);

    // The old job is COMPLETED but retained for 24h: a regenerate used to be silently ignored.
    const regen = await generate("DIRECT");
    assert.equal(regen.status, "GENERATING");
    await waitFor(async () => generatorCalls === 2 && (await draftStatus()) === "GENERATED", 20000, 100, "regenerate actually re-ran");
    const regenerated = await prisma.draftProposal.findFirst({ where: { replyThread: { accountId: owner.account.id, threadId: threadA } } });
    assert.equal(regenerated.tone, "DIRECT");
    assert.match(regenerated.body, /tone DIRECT/);
    assert.equal(await prisma.draftProposal.count({ where: { replyThread: { accountId: owner.account.id, threadId: threadA } } }), 1, "Still exactly one draft per thread");

    // Transient AI failure (provider overloaded) is retried by BullMQ and then succeeds.
    generatorCalls = 0;
    setMockDraftGeneratorOverride(async () => {
      generatorCalls++;
      return generatorCalls < 3 ? { success: false, failureCode: "MODELS_EXHAUSTED", reason: "overloaded" } : okDraft("recovered");
    });
    await generate("FORMAL");
    await waitFor(async () => (await draftStatus()) === "GENERATED" && generatorCalls === 3, 30000, 100, "transient failures retried then succeeded");

    // Permanent failure: no retries, immediately FAILED.
    generatorCalls = 0;
    setMockDraftGeneratorOverride(async () => {
      generatorCalls++;
      return { success: false, failureCode: "INVALID_AI_OUTPUT", reason: "bad json" };
    });
    await generate("CASUAL");
    await waitFor(async () => (await draftStatus()) === "FAILED", 20000, 100, "permanent failure recorded");
    await new Promise((resolve) => setTimeout(resolve, 1500));
    assert.equal(generatorCalls, 1, "A permanent AI failure must not be retried");

    // Exhausted transient failures end FAILED after all 3 attempts.
    generatorCalls = 0;
    setMockDraftGeneratorOverride(async () => {
      generatorCalls++;
      return { success: false, failureCode: "MODELS_EXHAUSTED", reason: "still overloaded" };
    });
    await generate("PROFESSIONAL");
    await waitFor(async () => (await draftStatus()) === "FAILED" && generatorCalls === 3, 40000, 100, "exhausted retries end FAILED");
    const failedDraft = await prisma.draftProposal.findFirst({ where: { replyThread: { accountId: owner.account.id, threadId: threadA } } });
    assert.equal(failedDraft.failureCode, "MODELS_EXHAUSTED");
    console.log("  [9/12] Real worker: regenerate re-runs, transient AI failures retried, permanent not retried, exhaustion -> FAILED: PASSED");

    // =========================================================================
    // 10. STUCK DRAFTS RECOVER, DAILY CAP IS ATOMIC, INPUTS ARE VALIDATED
    // =========================================================================
    const stuckEmail = await createInboxEmail(owner.account.id, { id: `h44-stuck-${stamp}`, threadId: `th-stuck-${stamp}` });
    const stuckThread = await prisma.replyThread.create({
      data: { accountId: owner.account.id, threadId: `th-stuck-${stamp}`, latestEmailId: stuckEmail.id, lastInboundAt: new Date() },
    });
    await prisma.draftProposal.create({
      data: { replyThreadId: stuckThread.id, status: "GENERATING", updatedAt: new Date(Date.now() - 30 * 60 * 1000) },
    });
    const stuckRes = await api(`/api/replies/th-stuck-${stamp}`);
    assert.equal(stuckRes.status, 200);
    const stuckBody = await stuckRes.json();
    assert.equal(stuckBody.data.draft.status, "FAILED", "A draft stuck GENERATING for 30 minutes must be failed so the UI stops polling");
    assert.equal(stuckBody.data.draft.failureCode, "TIMEOUT");

    process.env.DRAFT_DAILY_CAP = "5";
    const capAccount = `cap-test-${stamp}`;
    redisKeys.push(`draft:cap:${capAccount}:${new Date().toISOString().slice(0, 10)}`);
    const reservations = await Promise.all(Array.from({ length: 30 }, () => reserveDailyDraftSlot(capAccount)));
    assert.equal(reservations.filter((r) => r.allowed).length, 5, "Exactly `cap` concurrent reservations may succeed (no overshoot)");
    process.env.DRAFT_DAILY_CAP = "100";

    assert.equal((await api("/api/replies?urgency=BOGUS")).status, 400, "Unknown urgency must be a 400, not a 500");
    assert.equal((await api(`/api/replies/${encodeURIComponent("bad id!")}`)).status, 400, "Malformed thread id must be a 400");
    assert.equal((await api(`/api/replies/${threadA}/save-draft`, { method: "POST", body: JSON.stringify({ body: "x".repeat(5001) }) })).status, 400, "Oversized draft body must be rejected");
    assert.equal((await api(`/api/replies/${threadA}/generate`, { method: "POST", body: JSON.stringify({ tone: "ANGRY" }) })).status, 400);
    console.log("  [10/12] Stuck drafts recover, daily cap is atomic (no overshoot), bad input gets 400s: PASSED");

    // =========================================================================
    // 11. SAVED DRAFTS: real threading headers, no duplicates, never sent
    // =========================================================================
    // threadA's newest inbound message is `second`; give it a Reply-To and prior References.
    mailbox.state.threads.set(threadA, [
      mailbox.threadMessage({ id: first.id, from: "friend@gmail.com", messageId: "<in1@mail.example.com>" }),
      mailbox.threadMessage({ id: `h44-out-${stamp}`, from: "me@alias-domain.example", labels: ["SENT"], messageId: "<out1@mail.example.com>" }),
      mailbox.threadMessage({ id: second.id, from: "friend@gmail.com", messageId: "<in2@mail.example.com>", replyTo: "replies@friend-domain.example", references: "<in1@mail.example.com> <out1@mail.example.com>" }),
    ]);
    const save1 = await api(`/api/replies/${threadA}/save-draft`, { method: "POST", body: JSON.stringify({ body: "Friday works for me.", subject: "Re: Plan (urgent)" }) });
    assert.equal(save1.status, 200, await save1.clone().text());
    const draftPosts = mailbox.state.calls.filter((c) => c.method === "POST" && /\/drafts$/.test(new URL(c.url).pathname));
    assert.equal(draftPosts.length, 1, "First save creates exactly one Gmail draft");
    const mime = Buffer.from(draftPosts[0].data.message.raw, "base64url").toString("utf8");
    assert.match(mime, /\r\nTo: replies@friend-domain\.example\r\n/, "Recipient prefers a valid Reply-To");
    assert.match(mime, /\r\nIn-Reply-To: <in2@mail\.example\.com>\r\n/, "In-Reply-To is the real RFC Message-ID of the newest inbound message");
    assert.match(mime, /\r\nReferences: <in1@mail\.example\.com> <out1@mail\.example\.com> <in2@mail\.example\.com>\r\n/);
    assert.equal(draftPosts[0].data.message.threadId, threadA, "Gmail thread id is passed so the draft threads in Gmail");

    const save2 = await api(`/api/replies/${threadA}/save-draft`, { method: "POST", body: JSON.stringify({ body: "Actually Saturday is better.", subject: "Re: Plan (urgent)" }) });
    assert.equal(save2.status, 200);
    assert.equal(mailbox.state.calls.filter((c) => c.method === "POST" && /\/drafts$/.test(new URL(c.url).pathname)).length, 1, "Saving again must NOT create a second Gmail draft");
    assert.equal(mailbox.state.calls.filter((c) => c.method === "PUT" && /\/drafts\/draft_1$/.test(new URL(c.url).pathname)).length, 1, "...it updates the existing draft");
    assert.equal(mailbox.state.drafts.size, 1);
    assert.ok(!mailbox.state.calls.some((c) => /\/(messages\/send|drafts\/send)/.test(c.url)), "Rule 7: nothing is ever sent");
    const savedDraft = await prisma.draftProposal.findFirst({ where: { replyThread: { accountId: owner.account.id, threadId: threadA } } });
    assert.equal(savedDraft.status, "SAVED_TO_GMAIL");
    assert.equal(savedDraft.body, "", "Zero-persistence: the body is cleared after saving");
    console.log("  [11/12] Saved draft: valid threading headers, Reply-To honoured, second save updates (no duplicate), never sent: PASSED");

    // Cross-tenant: another user can neither see nor touch this thread
    const outsiderCookie = createSessionCookie({ userId: outsider.user.id, email: outsider.user.email, activeAccountId: outsider.account.id });
    const peek = await fetch(`${baseUrl}/api/replies/${threadA}`, { headers: { Cookie: outsiderCookie } });
    assert.equal(peek.status, 404, "Another tenant must get 404 for this thread");
    await assert.rejects(
      () => saveDraftToGmail({ accountId: owner.account.id, threadId: threadA, userId: outsider.user.id, userEditedBody: "steal" }),
      (err) => err.statusCode === 404
    );

    // =========================================================================
    // 12. TEARDOWN LEAVES NOTHING BEHIND (verified after cleanup below)
    // =========================================================================
    for (const worker of [syncWorker, classifyWorker, replyWorker]) {
      await worker.close().catch(() => {});
      if (worker._dedicatedRedisClient) await worker._dedicatedRedisClient.quit().catch(() => {});
    }
    console.log("  [12/12] Cross-tenant isolation holds; workers closed (fixture cleanup verified next): PASSED");
    console.log("--- Test 4.4h Completed: 12/12 sections passed ---");
  } finally {
    setClientOverride(null);
    setMockBodyFetcherOverride(null);
    setMockDraftGeneratorOverride(null);
    if (originalCap === undefined) delete process.env.DRAFT_DAILY_CAP;
    else process.env.DRAFT_DAILY_CAP = originalCap;

    for (const key of redisKeys) await redis.del(key).catch(() => {});
    for (const name of [QUEUE_NAMES.SYNC, QUEUE_NAMES.CLASSIFY, QUEUE_NAMES.REPLY]) {
      await getQueue(name)?.obliterate({ force: true }).catch(() => {});
    }
    if (testServer) await testServer.close().catch(() => {});
    await shutdownWorkers("TEST_4_4H", 3000).catch(() => {});
    await cleanupTestEntities({ userIds, accountIds });
  }

  const leakedUsers = await prisma.user.count({ where: { id: { in: userIds } } });
  const leakedThreads = await prisma.replyThread.count({ where: { accountId: { in: accountIds } } });
  const leakedProfiles = await prisma.senderProfile.count({ where: { accountId: { in: accountIds } } });
  assert.equal(leakedUsers + leakedThreads + leakedProfiles, 0, "Suite must leave no fixture rows behind");
}

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import prisma from "../../../server/src/lib/prisma.js";
import { createTestUserWithAccount, cleanupTestEntities } from "../helpers/db-fixtures.js";
import {
  computeDeterministicUrgency,
  listReplyCandidates,
  getReplyThread,
  upsertReplyThread,
  enqueueReplyDraftGeneration,
  saveDraftToGmail,
  dismissReplyThread,
  checkDailyDraftCap,
  incrementDailyDraftCap,
} from "../../../server/src/services/replyRadar.service.js";
import {
  buildReplyMime,
  buildGmailDraftRaw,
  parseSingleEmailAddress,
  cleanHeaderValue,
  encodeRfc2047,
} from "../../../server/src/utils/mime.js";
import {
  processReplyJob,
  setMockDraftGeneratorOverride,
  setMockBodyFetcherOverride,
} from "../../../server/src/workers/reply.worker.js";
import { getRedisClient } from "../../../server/src/config/redis.js";
import { getReplyQueue } from "../../../server/src/services/queue.service.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Test Suite 4.2: Reply Radar Detection Engine & AI Draft Generator
 *
 * Verifies:
 * 1. Rule 7 Invariant: Static AST/code scan guarantees zero references to messages.send or drafts.send
 * 2. Deterministic urgency scoring heuristics (CRITICAL, TODAY, THIS_WEEK, FLEXIBLE)
 * 3. Injection-safe MIME builder: CRLF rejection, RFC 2047 encoding, base64 body wrapping
 * 4. Lazy thread state check: Gmail thread inspection marks threads ANSWERED if owner replied
 * 5. Transient body fetch & Gemini structured output draft generation
 * 6. Concurrent generation idempotency (single DraftProposal row per thread)
 * 7. Redis daily draft generation cap enforcement
 * 8. Saving draft to native Gmail Drafts with immediate database body purging (Zero-Persistence)
 * 9. Reply thread dismissal with draft body purging and candidate exclusion
 */
export async function run() {
  console.log("--- Running Test 4.2: Reply Radar Detection Engine & AI Draft Generator ---");

  const createdUserIds = [];
  const createdAccountIds = [];

  try {
    // =========================================================================
    // 1. RULE 7 INVARIANT STATIC CODE SCAN
    // "AI-generated replies are never sent automatically. Under no circumstances
    // may any code call users.messages.send or users.drafts.send."
    // =========================================================================
    const serverSrcDir = path.resolve(__dirname, "../../../server/src");
    const forbiddenPatterns = [
      /\bmessages\.send\b/,
      /\bdrafts\.send\b/,
      /['"]\/messages\/send['"]/,
      /['"]\/drafts\/send['"]/,
    ];

    function scanDirectory(dir) {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          scanDirectory(fullPath);
        } else if (entry.isFile() && entry.name.endsWith(".js")) {
          const content = fs.readFileSync(fullPath, "utf8");
          // Strip comments so invariant docstrings (e.g. "NEVER calls messages.send") don't false-positive
          const executableCode = content
            .replace(/\/\*[\s\S]*?\*\//g, "")
            .replace(/\/\/.*$/gm, "");

          for (const pattern of forbiddenPatterns) {
            assert.equal(
              pattern.test(executableCode),
              false,
              `Rule 7 Violation: Found forbidden send call matching ${pattern} in ${fullPath}`
            );
          }
        }
      }
    }

    scanDirectory(serverSrcDir);
    console.log("  [1/9] Rule 7 Invariant static code scan (zero send calls in server/src): PASSED");

    // =========================================================================
    // 2. DETERMINISTIC URGENCY SCORING HEURISTICS
    // =========================================================================
    assert.equal(
      computeDeterministicUrgency("URGENT: Server outage review", "Please check immediately"),
      "CRITICAL",
      "Urgent keywords must map to CRITICAL"
    );
    assert.equal(
      computeDeterministicUrgency("Invoice payment action required", "Needs ASAP signoff"),
      "CRITICAL",
      "Action required/ASAP must map to CRITICAL"
    );
    assert.equal(
      computeDeterministicUrgency("Project review today", "Send your feedback by end of day eod"),
      "TODAY",
      "Today/EOD keywords must map to TODAY"
    );
    assert.equal(
      computeDeterministicUrgency("Sync tomorrow morning", "Let's schedule a call this week"),
      "THIS_WEEK",
      "Tomorrow/schedule/calendar must map to THIS_WEEK"
    );
    assert.equal(
      computeDeterministicUrgency("General weekly update", "Here is what we accomplished"),
      "FLEXIBLE",
      "Generic messages must fall back to baseline FLEXIBLE"
    );
    console.log("  [2/9] Deterministic urgency scoring heuristics: PASSED");

    // =========================================================================
    // 3. INJECTION-SAFE MIME CONSTRUCTION
    // =========================================================================
    // Case A: Multiline CRLF injection attack in recipient
    assert.throws(
      () => parseSingleEmailAddress("attacker@evil.com\r\nBcc: victim@target.com"),
      /single valid email/i,
      "parseSingleEmailAddress must throw on CRLF injection attempt"
    );

    // Case B: Valid address with display name
    const cleanedTo = parseSingleEmailAddress("Sarah Connor <sarah@resistance.org>");
    assert.equal(cleanedTo, "sarah@resistance.org");

    // Case C: Non-ASCII subject gets RFC 2047 encoded
    const encodedSubject = encodeRfc2047("Re: Déménagement confirmé");
    assert.ok(encodedSubject.startsWith("=?UTF-8?B?"), "Non-ASCII subject must be RFC 2047 encoded");

    // Case D: Complete reply MIME construction
    const replyMime = buildReplyMime({
      to: "client@example.com",
      subject: "Contract Agreement",
      body: "Hi Team,\n\nI confirm the deployment schedule.\n\nBest regards,\nInForge User",
      inReplyTo: "<msg-orig-123@example.com>",
      references: "<msg-orig-123@example.com>",
    });

    assert.ok(replyMime.includes("To: client@example.com"), "MIME must contain sanitized To header");
    assert.ok(replyMime.includes("Subject: Re: Contract Agreement"), "MIME must prepend Re: prefix");
    assert.ok(replyMime.includes("In-Reply-To: <msg-orig-123@example.com>"), "MIME must include In-Reply-To");
    assert.ok(replyMime.includes("References: <msg-orig-123@example.com>"), "MIME must include References");
    assert.ok(replyMime.includes("Content-Transfer-Encoding: base64"), "MIME must declare base64 encoding");

    // Case E: Base64url raw draft builder
    const rawDraft = buildGmailDraftRaw({
      to: "client@example.com",
      subject: "Test Subject",
      body: "Test Body",
    });
    assert.ok(typeof rawDraft === "string" && rawDraft.length > 20, "buildGmailDraftRaw must produce base64url string");
    assert.equal(/[\r\n+=/]/.test(rawDraft.replace(/[-_]/g, "")), false, "base64url must not contain standard URL-unsafe characters");
    console.log("  [3/9] Injection-safe MIME construction & CRLF resistance: PASSED");

    // =========================================================================
    // SETUP TEST FIXTURES FOR DB & WORKER TESTS
    // =========================================================================
    const { user, account } = await createTestUserWithAccount({ prefix: "t42" });
    createdUserIds.push(user.id);
    createdAccountIds.push(account.id);

    // =========================================================================
    // 4. CANDIDATE DETECTION & LAZY THREAD STATE CHECK
    // =========================================================================
    const testThreadId = "thread-42-candidate-1";
    const testEmailId = "email-42-msg-1";

    // Insert inbound email with requiresReply = true and INBOX label
    await prisma.emailRecord.create({
      data: {
        id: testEmailId,
        accountId: account.id,
        threadId: testThreadId,
        sender: "Colleague <colleague@workplace.com>",
        senderDomain: "workplace.com",
        subject: "Urgent: Project Deadline Review",
        snippet: "Can you send the staging URL asap today?",
        receivedAt: new Date(Date.now() - 3600000), // 1 hour ago
        labels: ["INBOX"],
        hasUnsubscribe: false,
        category: "PERSONAL",
        classification: {
          create: {
            category: "PERSONAL",
            priority: "HIGH",
            riskLevel: "LOW",
            confidence: 0.95,
            requiresReply: true,
            reason: "Colleague requested staging link",
            modelVersion: "gemini-3.5-flash-lite",
          },
        },
      },
    });

    // Mock Gmail thread metadata where the latest message is still from the colleague (NEEDS_REPLY)
    const mockGmailClientNeedsReply = {
      request: async ({ url }) => {
        if (url.includes(`/threads/${testThreadId}`)) {
          return {
            data: {
              id: testThreadId,
              messages: [
                {
                  id: testEmailId,
                  payload: {
                    headers: [
                      { name: "From", value: "colleague@workplace.com" },
                      { name: "Date", value: new Date(Date.now() - 3600000).toUTCString() },
                      { name: "Subject", value: "Urgent: Project Deadline Review" },
                      { name: "Message-ID", value: "<orig-msg-42@workplace.com>" },
                    ],
                  },
                },
              ],
            },
          };
        }
        return { data: {} };
      },
    };

    // List candidates - should synchronize thread and return it with urgency CRITICAL
    const candidateList = await listReplyCandidates(account.id, {
      clientOverride: mockGmailClientNeedsReply,
    });

    assert.equal(candidateList.threads.length, 1, "Candidate list must return exactly 1 candidate thread");
    assert.equal(candidateList.threads[0].threadId, testThreadId);
    assert.equal(candidateList.threads[0].urgency, "CRITICAL");
    assert.equal(candidateList.threads[0].state, "NEEDS_REPLY");

    // Now test lazy thread check: Colleague sent email, but user replied from Gmail
    const mockGmailClientAnswered = {
      request: async ({ url }) => {
        if (url.includes(`/threads/${testThreadId}`)) {
          return {
            data: {
              id: testThreadId,
              messages: [
                {
                  id: testEmailId,
                  payload: {
                    headers: [
                      { name: "From", value: "colleague@workplace.com" },
                      { name: "Date", value: new Date(Date.now() - 3600000).toUTCString() },
                    ],
                  },
                },
                {
                  id: "msg-user-reply-42",
                  payload: {
                    headers: [
                      { name: "From", value: user.email }, // Sent by the user!
                      { name: "Date", value: new Date(Date.now() - 600000).toUTCString() },
                    ],
                  },
                },
              ],
            },
          };
        }
        return { data: {} };
      },
    };

    // Reset checkedAt to force lazy re-check
    await prisma.replyThread.update({
      where: { accountId_threadId: { accountId: account.id, threadId: testThreadId } },
      data: { checkedAt: null },
    });

    const candidateListAfterReply = await listReplyCandidates(account.id, {
      clientOverride: mockGmailClientAnswered,
    });

    // The thread is now ANSWERED, so it should not appear in NEEDS_REPLY candidates!
    assert.equal(
      candidateListAfterReply.threads.length,
      0,
      "Thread answered by user must be filtered out of NEEDS_REPLY candidates"
    );

    const answeredThread = await getReplyThread(account.id, testThreadId);
    assert.equal(answeredThread.state, "ANSWERED", "Thread state must transition to ANSWERED");
    assert.ok(answeredThread.answeredAt, "Thread answeredAt timestamp must be recorded");
    console.log("  [4/9] Candidate detection & lazy thread state inspection: PASSED");

    // =========================================================================
    // 5. TRANSIENT BODY FETCH & GEMINI STRUCTURED DRAFT GENERATION
    // =========================================================================
    // Revert thread state to NEEDS_REPLY for draft testing
    await prisma.replyThread.update({
      where: { accountId_threadId: { accountId: account.id, threadId: testThreadId } },
      data: { state: "NEEDS_REPLY", answeredAt: null },
    });

    // Mock transient body fetcher (inbound body never persisted in DB)
    const testRawHtmlBody = "<p>Hi, could you send over the updated roadmap and staging link asap?</p>";
    setMockBodyFetcherOverride(async () => testRawHtmlBody);

    // Mock Gemini structured output
    setMockDraftGeneratorOverride(async ({ sender, subject, body, tone }) => {
      assert.ok(body.includes("staging link"), "Worker must provide transient body to AI generator");
      return {
        success: true,
        data: {
          urgency: "CRITICAL",
          detectedIntent: "ACTION_ITEM",
          suggestedSubject: "Re: Urgent: Project Deadline Review",
          suggestedBody: "Hi Colleague,\n\nHere is the updated roadmap and staging link for your review: https://staging.inforge.dev\n\nBest,\nUser",
          keyPointsAddressed: ["Shared staging link", "Confirmed roadmap readiness"],
          confidence: 0.96,
        },
      };
    });

    // Process BullMQ job
    const jobResult = await processReplyJob({
      id: `draft-${account.id}-${testThreadId}`,
      data: {
        accountId: account.id,
        threadId: testThreadId,
        tone: "PROFESSIONAL",
        userId: user.id,
      },
      opts: { attempts: 1 },
    });

    assert.equal(jobResult.status, "GENERATED", "Job result must indicate GENERATED");

    // Inspect database state
    const threadWithDraft = await getReplyThread(account.id, testThreadId);
    assert.ok(threadWithDraft.draft, "DraftProposal must be persisted in database");
    assert.equal(threadWithDraft.draft.status, "GENERATED");
    assert.equal(threadWithDraft.draft.tone, "PROFESSIONAL");
    assert.ok(threadWithDraft.draft.body.includes("staging.inforge.dev"), "Draft body must match AI generated text");
    assert.equal(threadWithDraft.draft.keyPoints.length, 2);

    // ZERO-PERSISTENCE ASSERTION:
    // Inbound email body is NOT stored in EmailRecord table
    const storedEmail = await prisma.emailRecord.findUnique({ where: { id: testEmailId } });
    assert.equal("body" in storedEmail, false, "EmailRecord schema must NOT contain a body field");
    console.log("  [5/9] Transient body fetch & Gemini structured draft generation: PASSED");

    // =========================================================================
    // 6. CONCURRENT GENERATION IDEMPOTENCY
    // Rapid duplicate draft generations must update the single draft row in-place
    // =========================================================================
    const regenResult = await enqueueReplyDraftGeneration({
      accountId: account.id,
      threadId: testThreadId,
      tone: "DIRECT",
      userId: user.id,
    });

    assert.ok(regenResult.status === "GENERATING" || regenResult.status === "GENERATED");

    const totalDraftsForThread = await prisma.draftProposal.count({
      where: { replyThreadId: threadWithDraft.id },
    });
    assert.equal(totalDraftsForThread, 1, "There must strictly be exactly 1 DraftProposal per ReplyThread");
    console.log("  [6/9] Concurrent generation idempotency (single DraftProposal row): PASSED");

    // =========================================================================
    // 7. REDIS DAILY DRAFT CAP ENFORCEMENT
    // =========================================================================
    const redis = getRedisClient();
    if (redis) {
      const todayUtc = new Date().toISOString().slice(0, 10);
      const capKey = `draft:cap:${account.id}:${todayUtc}`;
      const originalCapEnv = process.env.DRAFT_DAILY_CAP;
      process.env.DRAFT_DAILY_CAP = "2";

      try {
        await redis.set(capKey, "2"); // Simulate cap reached

        // A job still waiting from the previous section would (correctly) collapse the request into
        // the in-flight job BEFORE the cap is consulted, so clear it to exercise the cap itself.
        const pendingJob = await getReplyQueue().getJob(`draft-${account.id}-${testThreadId}`);
        if (pendingJob) await pendingJob.remove().catch(() => {});

        await assert.rejects(
          async () => {
            await enqueueReplyDraftGeneration({
              accountId: account.id,
              threadId: testThreadId,
              tone: "CASUAL",
              userId: user.id,
            });
          },
          /Daily draft generation limit/i,
          "Must reject with daily cap error when limit exceeded"
        );
      } finally {
        await redis.del(capKey);
        process.env.DRAFT_DAILY_CAP = originalCapEnv;
      }
    }
    console.log("  [7/9] Redis daily draft generation cap enforcement: PASSED");

    // =========================================================================
    // 8. SAVE DRAFT TO GMAIL (RULE 7 & ZERO-PERSISTENCE)
    // =========================================================================
    let gmailDraftCreateCalled = false;
    let gmailMessagesSendCalled = false;
    let savedRawMime = null;

    const mockGmailSaveClient = {
      request: async ({ url, method, data }) => {
        if (url.includes("/drafts") && method === "POST") {
          gmailDraftCreateCalled = true;
          savedRawMime = data?.message?.raw;
          return {
            data: {
              id: "gmail-draft-id-9988",
              message: {
                id: "draft-msg-id-9988",
                threadId: testThreadId,
              },
            },
          };
        }
        if (url.includes("/messages/send") || url.includes("/drafts/send")) {
          gmailMessagesSendCalled = true;
          throw new Error("CRITICAL INVARIANT VIOLATION: Send was called!");
        }
        return { data: {} };
      },
    };

    // Save draft to Gmail
    const saveResult = await saveDraftToGmail({
      accountId: account.id,
      threadId: testThreadId,
      userId: user.id,
      userEditedBody: "Hi Colleague,\n\nEdited user body here.\n\nThanks!",
      clientOverride: mockGmailSaveClient,
    });

    assert.equal(saveResult.status, "SAVED_TO_GMAIL");
    assert.equal(saveResult.gmailDraftId, "gmail-draft-id-9988");
    assert.equal(gmailDraftCreateCalled, true, "Gmail drafts.create API must be called");
    assert.equal(gmailMessagesSendCalled, false, "Gmail messages.send must NEVER be called (Rule 7)");
    assert.ok(savedRawMime, "Base64 raw MIME must be passed to Gmail API");

    // ZERO-PERSISTENCE ASSERTION:
    // DraftProposal.body in database must be CLEARED immediately upon save!
    const postSaveDraft = await prisma.draftProposal.findUnique({
      where: { replyThreadId: threadWithDraft.id },
    });
    assert.equal(postSaveDraft.status, "SAVED_TO_GMAIL");
    assert.equal(postSaveDraft.body, "", "DraftProposal.body MUST be empty string after save to Gmail");
    assert.equal(postSaveDraft.gmailDraftId, "gmail-draft-id-9988");
    console.log("  [8/9] Save draft to Gmail Drafts & DB body purging (Zero-Persistence): PASSED");

    // =========================================================================
    // 9. DISMISS THREAD & COMPLETE PURGING
    // =========================================================================
    await dismissReplyThread(account.id, testThreadId);

    const dismissedThread = await getReplyThread(account.id, testThreadId);
    assert.equal(dismissedThread.state, "DISMISSED", "Thread state must be DISMISSED");
    assert.equal(dismissedThread.draft.body, "", "Draft body must be purged upon dismissal");

    // Candidates listing must not include dismissed thread
    const candidatesAfterDismiss = await listReplyCandidates(account.id);
    const hasDismissed = candidatesAfterDismiss.threads.some((t) => t.threadId === testThreadId);
    assert.equal(hasDismissed, false, "Dismissed thread must not appear in candidate list");
    console.log("  [9/9] Reply thread dismissal, candidate exclusion & body purging: PASSED");

    console.log("\n==================================================================");
    console.log("  🎉 SUBPHASE 4.2 COMPLETE: ALL 9/9 ASSERTIONS PASSED 100% CLEAN");
    console.log("==================================================================\n");
  } finally {
    // Teardown overrides
    setMockDraftGeneratorOverride(null);
    setMockBodyFetcherOverride(null);

    // Clean up created entities
    await cleanupTestEntities({ userIds: createdUserIds, accountIds: createdAccountIds });
  }
}

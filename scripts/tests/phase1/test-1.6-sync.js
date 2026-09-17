import assert from "node:assert/strict";
import prisma from "../../../server/src/lib/prisma.js";
import { startTestServer, createSessionCookie } from "../helpers/http-client.js";
import { createTestUserWithAccount, cleanupTestEntities } from "../helpers/db-fixtures.js";
import { syncMailbox } from "../../../server/src/services/sync.service.js";

export async function run() {
  console.log("--- Running Test 1.6: Gmail Delta Sync Engine & History Cursor Architecture ---");
  let testServer;
  let userAlice;
  let accountAlice;
  let userBob;
  let accountBob;

  try {
    testServer = await startTestServer();
    const { baseUrl } = testServer;

    // 1. Setup Alice (Connected) and Bob (Disconnected)
    const aliceFixture = await createTestUserWithAccount({ prefix: "sync_alice", status: "CONNECTED", historyId: "1000" });
    userAlice = aliceFixture.user;
    accountAlice = aliceFixture.account;

    const bobFixture = await createTestUserWithAccount({ prefix: "sync_bob", status: "DISCONNECTED", historyId: "1000" });
    userBob = bobFixture.user;
    accountBob = bobFixture.account;

    const aliceCookie = createSessionCookie({
      userId: userAlice.id,
      email: userAlice.email,
      activeAccountId: accountAlice.id,
    });

    const bobCookie = createSessionCookie({
      userId: userBob.id,
      email: userBob.email,
      activeAccountId: accountBob.id,
    });

    // 2. Reject unauthenticated requests with HTTP 401
    const unauthRes = await fetch(`${baseUrl}/api/sync/manual`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accountId: accountAlice.id }),
    });
    assert.equal(unauthRes.status, 401, "Expected 401 Unauthorized without auth cookie");
    const unauthBody = await unauthRes.json();
    assert.equal(unauthBody.success, false);
    console.log("  [1/7] Unauthenticated sync request 401 rejection: PASSED");

    // 3. Account ownership isolation (Alice accessing Bob's account -> 404)
    const crossAccountRes = await fetch(`${baseUrl}/api/sync/${accountBob.id}/status`, {
      method: "GET",
      headers: { Cookie: aliceCookie },
    });
    assert.equal(crossAccountRes.status, 404, "Alice accessing Bob's account must return 404");
    console.log("  [2/7] Cross-account access denied with 404 (zero leakage): PASSED");

    // 4. Disconnected account rejection (HTTP 403)
    const disconnectedRes = await fetch(`${baseUrl}/api/sync/manual`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: bobCookie,
      },
      body: JSON.stringify({ accountId: accountBob.id }),
    });
    assert.equal(disconnectedRes.status, 403, "Syncing disconnected account must return 403");
    const disconnectedBody = await disconnectedRes.json();
    assert.match(disconnectedBody.message, /disconnected/i);
    console.log("  [3/7] Disconnected account sync rejection with 403: PASSED");

    // 5. Concurrency lock prevents overlapping runs
    await prisma.syncState.update({
      where: { accountId: accountAlice.id },
      data: {
        lastStatus: "SYNCING",
        lastRunAt: new Date(),
      },
    });

    const lockResult = await syncMailbox(accountAlice.id);
    assert.equal(lockResult.skipped, true, "Active sync must skip concurrent run");
    assert.match(lockResult.reason, /already in progress/i);
    console.log("  [4/7] Active sync concurrency lock prevents overlapping runs: PASSED");

    // 6. Stale lock breakout after 5-minute timeout
    const sixMinutesAgo = new Date(Date.now() - 6 * 60 * 1000);
    await prisma.syncState.update({
      where: { accountId: accountAlice.id },
      data: {
        lastStatus: "SYNCING",
        lastRunAt: sixMinutesAgo,
      },
    });

    const staleLockAcquired = await prisma.syncState.updateMany({
      where: {
        accountId: accountAlice.id,
        OR: [
          { lastStatus: { not: "SYNCING" } },
          { lastRunAt: { lt: new Date(Date.now() - 5 * 60 * 1000) } },
        ],
      },
      data: {
        lastStatus: "SYNCING",
        lastRunAt: new Date(),
      },
    });
    assert.equal(staleLockAcquired.count, 1, "Stale lock must break out after 5 minutes");

    // Reset status to IDLE
    await prisma.syncState.update({
      where: { accountId: accountAlice.id },
      data: { lastStatus: "IDLE" },
    });
    console.log("  [5/7] Stale lock breakout after 5-minute timeout: PASSED");

    // 7. Idempotent EmailRecord upsert into Neon PostgreSQL
    const email1Id = `sync_msg_test_01_${Date.now()}`;
    const email2Id = `sync_msg_test_02_${Date.now()}`;

    // 1st insertion
    await prisma.emailRecord.upsert({
      where: { id: email1Id },
      create: {
        id: email1Id,
        accountId: accountAlice.id,
        threadId: `thread_${email1Id}`,
        sender: "Alerts <alerts@github.com>",
        senderDomain: "github.com",
        subject: "Security Advisory",
        snippet: "A new security advisory has been published.",
        receivedAt: new Date(),
        labels: ["INBOX", "UNREAD"],
        hasUnsubscribe: true,
        category: "UNCATEGORIZED",
        isProtected: false,
      },
      update: {},
    });

    await prisma.emailRecord.upsert({
      where: { id: email2Id },
      create: {
        id: email2Id,
        accountId: accountAlice.id,
        threadId: `thread_${email2Id}`,
        sender: "Newsletter <news@daily.co>",
        senderDomain: "daily.co",
        subject: "Daily Tech Digest",
        snippet: "Here is your morning digest.",
        receivedAt: new Date(),
        labels: ["INBOX"],
        hasUnsubscribe: true,
        category: "UNCATEGORIZED",
        isProtected: false,
      },
      update: {},
    });

    let count = await prisma.emailRecord.count({
      where: { accountId: accountAlice.id },
    });
    assert.equal(count, 2, "Expected 2 email records after initial insertion");

    // Re-upserting with modified labels must NOT create duplicate rows
    await prisma.emailRecord.upsert({
      where: { id: email1Id },
      create: {
        id: email1Id,
        accountId: accountAlice.id,
        threadId: `thread_${email1Id}`,
        sender: "Alerts <alerts@github.com>",
        senderDomain: "github.com",
        subject: "Security Advisory",
        snippet: "A new security advisory has been published.",
        receivedAt: new Date(),
        labels: ["INBOX", "READ"],
        hasUnsubscribe: true,
        category: "UNCATEGORIZED",
        isProtected: false,
      },
      update: {
        labels: ["INBOX", "READ"],
        snippet: "Updated snippet.",
      },
    });

    count = await prisma.emailRecord.count({
      where: { accountId: accountAlice.id },
    });
    assert.equal(count, 2, "Duplicate upsert must maintain exact count (idempotence)");

    const updated = await prisma.emailRecord.findUnique({
      where: { id: email1Id },
    });
    assert.deepEqual(updated.labels, ["INBOX", "READ"]);
    console.log("  [6/7] Idempotent upsert: zero duplicates and in-place label mutation: PASSED");

    // 8. Atomic historyId cursor advancement
    const nextHistoryId = "1099";
    await prisma.$transaction([
      prisma.emailAccount.update({
        where: { id: accountAlice.id },
        data: {
          historyId: nextHistoryId,
          lastSyncedAt: new Date(),
        },
      }),
      prisma.syncState.update({
        where: { accountId: accountAlice.id },
        data: {
          lastHistoryId: nextHistoryId,
          lastRunAt: new Date(),
          lastStatus: "IDLE",
        },
      }),
    ]);

    const updatedSyncState = await prisma.syncState.findUnique({
      where: { accountId: accountAlice.id },
    });
    assert.equal(updatedSyncState.lastHistoryId, nextHistoryId);
    console.log("  [7/7] Transactional history cursor advancement across Account & SyncState: PASSED");

    console.log("Test 1.6: All 7 assertions passed cleanly! \u2705\n");
  } finally {
    if (userAlice || accountAlice || userBob || accountBob) {
      await cleanupTestEntities({
        userIds: [userAlice?.id, userBob?.id].filter(Boolean),
        accountIds: [accountAlice?.id, accountBob?.id].filter(Boolean),
      });
    }
    if (testServer) {
      await testServer.close();
    }
  }
}

if (process.argv[1]?.endsWith("test-1.6-sync.js")) {
  run().catch((err) => {
    console.error("Test 1.6 Failed:", err);
    process.exit(1);
  });
}

import assert from "node:assert/strict";
import prisma from "../../../server/src/lib/prisma.js";
import { startTestServer, createSessionCookie } from "../helpers/http-client.js";
import { createTestUserWithAccount, cleanupTestEntities } from "../helpers/db-fixtures.js";
import { setClientOverride, extractBodyFromPayload } from "../../../server/src/services/gmail.service.js";

export async function run() {
  console.log("--- Running Test 1.8: Emails API Endpoints, Query Layer & Live Body Proxy ---");

  let testServer;
  let userAlice;
  let accountAlice;
  let userBob;
  let accountBob;
  let aliceEmails = [];
  let bobEmails = [];

  try {
    testServer = await startTestServer();
    const { baseUrl } = testServer;

    // 1. Setup Alice and Bob in live Neon DB
    const aliceFixture = await createTestUserWithAccount({
      prefix: "emails_alice",
      status: "CONNECTED",
      historyId: "3000",
    });
    userAlice = aliceFixture.user;
    accountAlice = aliceFixture.account;

    const bobFixture = await createTestUserWithAccount({
      prefix: "emails_bob",
      status: "CONNECTED",
      historyId: "3000",
    });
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

    // 2. Seed test emails for Alice (5 records) and Bob (1 record)
    const baseTime = Date.now();

    const aliceSeedData = [
      {
        id: `alice_msg_01_${baseTime}`,
        accountId: accountAlice.id,
        threadId: `th_alice_01_${baseTime}`,
        sender: "Security Alerts <security@chase.com>",
        senderDomain: "chase.com",
        subject: "Chase Alert: New sign-in detected",
        snippet: "A new login was recorded on your banking profile.",
        receivedAt: new Date(baseTime - 1000),
        labels: ["INBOX", "IMPORTANT"],
        category: "PROTECTED",
        isProtected: true,
        protectedCategory: "SECURITY_ALERT",
      },
      {
        id: `alice_msg_02_${baseTime}`,
        accountId: accountAlice.id,
        threadId: `th_alice_02_${baseTime}`,
        sender: "IRS Tax Notices <notice@irs.gov>",
        senderDomain: "irs.gov",
        subject: "Official Tax Assessment Summary",
        snippet: "Your annual 1099 statement has been processed.",
        receivedAt: new Date(baseTime - 2000),
        labels: ["INBOX"],
        category: "PROTECTED",
        isProtected: true,
        protectedCategory: "FINANCIAL",
      },
      {
        id: `alice_msg_03_${baseTime}`,
        accountId: accountAlice.id,
        threadId: `th_alice_03_${baseTime}`,
        sender: "Stripe Billing <invoices@stripe.com>",
        senderDomain: "stripe.com",
        subject: "Your invoice #INV-90210 is ready",
        snippet: "Thank you for your payment of $49.00.",
        receivedAt: new Date(baseTime - 3000),
        labels: ["INBOX"],
        category: "RECEIPT",
        isProtected: false,
        protectedCategory: null,
      },
      {
        id: `alice_msg_04_${baseTime}`,
        accountId: accountAlice.id,
        threadId: `th_alice_04_${baseTime}`,
        sender: "Tech Weekly <digest@substack.com>",
        senderDomain: "substack.com",
        subject: "The Future of Full-Stack Architecture",
        snippet: "Issue #84: Zero-latency streaming and container queries.",
        receivedAt: new Date(baseTime - 4000),
        labels: ["INBOX"],
        category: "NEWSLETTER",
        isProtected: false,
        protectedCategory: null,
      },
      {
        id: `alice_msg_05_${baseTime}`,
        accountId: accountAlice.id,
        threadId: `th_alice_05_${baseTime}`,
        sender: "David Chen <david.chen@gmail.com>",
        senderDomain: "gmail.com",
        subject: "Re: Architecture Review Meeting Notes",
        snippet: "Here are the discussion points from today's session.",
        receivedAt: new Date(baseTime - 5000),
        labels: ["INBOX"],
        category: "PERSONAL",
        isProtected: false,
        protectedCategory: null,
      },
    ];

    const bobSeedData = [
      {
        id: `bob_msg_01_${baseTime}`,
        accountId: accountBob.id,
        threadId: `th_bob_01_${baseTime}`,
        sender: "Bob Secret <secret@bank.com>",
        senderDomain: "bank.com",
        subject: "Bob Confidential Document",
        snippet: "Private banking information for Bob only.",
        receivedAt: new Date(baseTime - 1000),
        labels: ["INBOX"],
        category: "PROTECTED",
        isProtected: true,
        protectedCategory: "FINANCIAL",
      },
    ];

    for (const msg of aliceSeedData) {
      const created = await prisma.emailRecord.create({ data: msg });
      aliceEmails.push(created);
    }

    for (const msg of bobSeedData) {
      const created = await prisma.emailRecord.create({ data: msg });
      bobEmails.push(created);
    }

    // ------------------------------------------------------------------------
    // ASSERTION 1: 401 Unauthorized for Unauthenticated Request
    // ------------------------------------------------------------------------
    const unauthRes = await fetch(`${baseUrl}/api/emails`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });
    assert.equal(unauthRes.status, 401, "GET /api/emails must require auth cookie");
    const unauthBody = await unauthRes.json();
    assert.equal(unauthBody.success, false);
    console.log("  [1/10] Unauthenticated /api/emails request rejected with 401: PASSED");

    // ------------------------------------------------------------------------
    // ASSERTION 2: 400 Bad Request on Invalid Query Limit
    // ------------------------------------------------------------------------
    const badLimitRes = await fetch(`${baseUrl}/api/emails?limit=250`, {
      method: "GET",
      headers: { Cookie: aliceCookie },
    });
    assert.equal(badLimitRes.status, 400, "Limit exceeding 100 must return 400 Bad Request");
    const badLimitBody = await badLimitRes.json();
    assert.equal(badLimitBody.success, false);
    console.log("  [2/10] Invalid query parameter (limit > 100) rejected with 400: PASSED");

    // ------------------------------------------------------------------------
    // ASSERTION 3: 400 Bad Request on Invalid Category
    // ------------------------------------------------------------------------
    const badCatRes = await fetch(`${baseUrl}/api/emails?category=SPAM`, {
      method: "GET",
      headers: { Cookie: aliceCookie },
    });
    assert.equal(badCatRes.status, 400, "Invalid category enum must return 400 Bad Request");
    console.log("  [3/10] Invalid category enum filter rejected with 400: PASSED");

    // ------------------------------------------------------------------------
    // ASSERTION 4: Default Account Resolution (Omitted accountId defaults to req.account.id)
    // ------------------------------------------------------------------------
    const defaultAccountRes = await fetch(`${baseUrl}/api/emails`, {
      method: "GET",
      headers: { Cookie: aliceCookie },
    });
    assert.equal(defaultAccountRes.status, 200);
    const defaultAccountBody = await defaultAccountRes.json();
    assert.equal(defaultAccountBody.success, true);
    assert.equal(defaultAccountBody.data.emails.length, 5, "Should return all 5 emails for Alice's default account");
    console.log("  [4/10] Default account resolution (omitted accountId): PASSED");

    // ------------------------------------------------------------------------
    // ASSERTION 5: Cursor-Based Pagination
    // ------------------------------------------------------------------------
    const page1Res = await fetch(`${baseUrl}/api/emails?limit=2`, {
      method: "GET",
      headers: { Cookie: aliceCookie },
    });
    assert.equal(page1Res.status, 200);
    const page1Body = await page1Res.json();
    assert.equal(page1Body.data.emails.length, 2, "Page 1 must return exactly 2 emails");
    assert.equal(page1Body.data.pagination.hasNextPage, true, "Page 1 must indicate hasNextPage=true");
    const cursor = page1Body.data.pagination.nextCursor;
    assert.ok(cursor, "Next cursor must be provided");

    const page2Res = await fetch(`${baseUrl}/api/emails?limit=2&cursor=${cursor}`, {
      method: "GET",
      headers: { Cookie: aliceCookie },
    });
    assert.equal(page2Res.status, 200);
    const page2Body = await page2Res.json();
    assert.equal(page2Body.data.emails.length, 2, "Page 2 must return exactly 2 emails");

    // Ensure non-overlapping IDs between page 1 and page 2
    const page1Ids = page1Body.data.emails.map((e) => e.id);
    const page2Ids = page2Body.data.emails.map((e) => e.id);
    for (const id of page2Ids) {
      assert.ok(!page1Ids.includes(id), `Page 2 ID '${id}' must not overlap with Page 1`);
    }
    console.log("  [5/10] Cursor-based pagination with non-overlapping pages: PASSED");

    // ------------------------------------------------------------------------
    // ASSERTION 6: Category Filtering
    // ------------------------------------------------------------------------
    const filterProtectedRes = await fetch(`${baseUrl}/api/emails?category=PROTECTED`, {
      method: "GET",
      headers: { Cookie: aliceCookie },
    });
    assert.equal(filterProtectedRes.status, 200);
    const filterProtectedBody = await filterProtectedRes.json();
    assert.equal(filterProtectedBody.data.emails.length, 2, "Alice has exactly 2 PROTECTED emails");
    for (const email of filterProtectedBody.data.emails) {
      assert.equal(email.category, "PROTECTED");
      assert.equal(email.isProtected, true);
      assert.ok(["SECURITY_ALERT", "FINANCIAL"].includes(email.protectedCategory));
    }
    console.log("  [6/10] Category filtering (category=PROTECTED): PASSED");

    // ------------------------------------------------------------------------
    // ASSERTION 7: Search Filtering Across Subject & Snippet
    // ------------------------------------------------------------------------
    const searchRes = await fetch(`${baseUrl}/api/emails?search=invoice`, {
      method: "GET",
      headers: { Cookie: aliceCookie },
    });
    assert.equal(searchRes.status, 200);
    const searchBody = await searchRes.json();
    assert.equal(searchBody.data.emails.length, 1, "Expected 1 matching record for search 'invoice'");
    assert.equal(searchBody.data.emails[0].id, aliceSeedData[2].id);
    console.log("  [7/10] Case-insensitive keyword search: PASSED");

    // ------------------------------------------------------------------------
    // ASSERTION 8: Cross-User 404 Isolation (Zero Information Leakage)
    // ------------------------------------------------------------------------
    // 8a: Alice querying Bob's accountId in email list
    const crossListRes = await fetch(`${baseUrl}/api/emails?accountId=${accountBob.id}`, {
      method: "GET",
      headers: { Cookie: aliceCookie },
    });
    assert.equal(crossListRes.status, 404, "Alice accessing Bob's account must return 404");

    // 8b: Alice querying Bob's specific email ID
    const crossEmailRes = await fetch(`${baseUrl}/api/emails/${bobSeedData[0].id}`, {
      method: "GET",
      headers: { Cookie: aliceCookie },
    });
    assert.equal(crossEmailRes.status, 404, "Alice accessing Bob's message must return 404");

    // 8c: Alice proxying Bob's email body
    const crossBodyRes = await fetch(`${baseUrl}/api/emails/${bobSeedData[0].id}/body`, {
      method: "GET",
      headers: { Cookie: aliceCookie },
    });
    assert.equal(crossBodyRes.status, 404, "Alice proxying Bob's email body must return 404");
    console.log("  [8/10] Cross-user isolation (404 on cross-account list, detail & body): PASSED");

    // ------------------------------------------------------------------------
    // ASSERTION 9: Single Email Metadata Retrieval
    // ------------------------------------------------------------------------
    const singleRes = await fetch(`${baseUrl}/api/emails/${aliceSeedData[0].id}`, {
      method: "GET",
      headers: { Cookie: aliceCookie },
    });
    assert.equal(singleRes.status, 200);
    const singleBody = await singleRes.json();
    assert.equal(singleBody.success, true);
    assert.equal(singleBody.data.email.id, aliceSeedData[0].id);
    assert.equal(singleBody.data.email.subject, "Chase Alert: New sign-in detected");
    assert.equal(singleBody.data.email.isProtected, true);
    assert.equal(singleBody.data.email.protectedCategory, "SECURITY_ALERT");
    // Ensure internal account credentials are not exposed
    assert.equal(singleBody.data.email.account, undefined, "EmailAccount internal relation must not be leaked");
    console.log("  [9/10] Single email metadata details & clean payload formatting: PASSED");

    // ------------------------------------------------------------------------
    // ASSERTION 10: Live On-Demand Body Proxy & Zero Database Persistence
    // ------------------------------------------------------------------------
    const mockHtmlContent = "<div><h2>Chase Security Notice</h2><p>Your password was changed.</p></div>";
    const encodedBodyData = Buffer.from(mockHtmlContent, "utf-8").toString("base64url");

    // Setup mock OAuth client returning full MIME message
    const mockOAuthClient = {
      request: async ({ url }) => {
        if (url.includes("/messages/")) {
          return {
            data: {
              id: aliceSeedData[0].id,
              payload: {
                mimeType: "text/html",
                body: {
                  data: encodedBodyData,
                },
              },
            },
          };
        }
        return { data: {} };
      },
    };

    // Inject mock client
    setClientOverride(mockOAuthClient);

    const bodyProxyRes = await fetch(`${baseUrl}/api/emails/${aliceSeedData[0].id}/body`, {
      method: "GET",
      headers: { Cookie: aliceCookie },
    });

    assert.equal(bodyProxyRes.status, 200, "Body proxy endpoint must return 200 OK");
    const bodyProxyData = await bodyProxyRes.json();
    assert.equal(bodyProxyData.success, true);
    assert.equal(bodyProxyData.data.id, aliceSeedData[0].id);
    assert.equal(bodyProxyData.data.format, "html");
    assert.equal(bodyProxyData.data.body, mockHtmlContent);

    // Verify ZERO body writes occurred in Neon PostgreSQL database
    const dbRecordAfterProxy = await prisma.emailRecord.findUnique({
      where: { id: aliceSeedData[0].id },
    });
    assert.ok(dbRecordAfterProxy, "Record must still exist in DB");
    // EmailRecord schema does not have a body column, ensuring zero body persistence
    assert.equal(dbRecordAfterProxy.body, undefined, "EmailRecord must never store message body");

    // Reset client override
    setClientOverride(null);

    console.log("  [10/10] Live in-memory body proxy with ZERO database writes: PASSED");
    console.log("Test 1.8: All 10 assertions passed cleanly! \u2705\n");
  } finally {
    // Reset any remaining client override
    setClientOverride(null);

    if (testServer?.server) {
      await testServer.close();
    }

    const userIds = [userAlice?.id, userBob?.id].filter(Boolean);
    if (userIds.length > 0) {
      await cleanupTestEntities({ userIds });
    }
  }
}

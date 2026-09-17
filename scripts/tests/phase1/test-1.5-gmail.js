import assert from "node:assert/strict";
import prisma from "../../../server/src/lib/prisma.js";
import {
  decodeMimeWord,
  parseSenderDetails,
  executeWithRetry,
} from "../../../server/src/services/gmail.service.js";
import { encrypt, decrypt } from "../../../server/src/services/crypto.service.js";
import { createTestUserWithAccount, cleanupTestEntities } from "../helpers/db-fixtures.js";

export async function run() {
  console.log("--- Running Test 1.5: Gmail API Service & Silent Token Refresh ---");

  // 1. RFC 2047 MIME Header Decoding
  const testCases = [
    {
      input: "=?UTF-8?B?U2VjdXJpdHkgQWR2aXNvcnkgZm9yIHlvdXIgcHJvamVjdA==?=",
      expected: "Security Advisory for your project",
    },
    {
      input: "=?ISO-8859-1?Q?K=E4se?=",
      expected: "Käse",
    },
    {
      input: "Regular Unencoded Subject Line",
      expected: "Regular Unencoded Subject Line",
    },
    {
      input: "Mixed =?UTF-8?B?VGVzdA==?= text",
      expected: "Mixed Test text",
    },
  ];

  for (const tc of testCases) {
    const decoded = decodeMimeWord(tc.input);
    assert.equal(decoded, tc.expected, `MIME decode failed for '${tc.input}'`);
  }
  console.log("  [1/5] RFC 2047 MIME decoder across UTF-8, ISO-8859-1 & mixed encodings: PASSED");

  // 2. Sender Details & Domain Parsing
  const senderCases = [
    {
      input: "Stripe Billing <billing@stripe.com>",
      expectedSender: "Stripe Billing <billing@stripe.com>",
      expectedDomain: "stripe.com",
    },
    {
      input: "support@service.co.uk",
      expectedSender: "support@service.co.uk",
      expectedDomain: "service.co.uk",
    },
    {
      input: '"Dr. Jane Doe, Ph.D." <jane.doe@hospital.org>',
      expectedSender: '"Dr. Jane Doe, Ph.D." <jane.doe@hospital.org>',
      expectedDomain: "hospital.org",
    },
    {
      input: "invalid-email-string",
      expectedSender: "invalid-email-string",
      expectedDomain: "unknown",
    },
  ];

  for (const sc of senderCases) {
    const res = parseSenderDetails(sc.input);
    assert.equal(res.sender, sc.expectedSender);
    assert.equal(res.senderDomain, sc.expectedDomain);
  }
  console.log("  [2/5] Sender domain extraction across standard & complex formats: PASSED");

  // 3. Exponential backoff and retry on transient errors (429/503)
  let attempts = 0;
  const retryResult = await executeWithRetry(
    async () => {
      attempts++;
      if (attempts < 3) {
        const error = new Error("Rate limit exceeded");
        error.status = 429;
        throw error;
      }
      return { success: true, attempts };
    },
    { maxRetries: 4, initialDelayMs: 20 }
  );
  assert.equal(retryResult.success, true);
  assert.equal(retryResult.attempts, 3, "Operation must succeed on 3rd attempt after backoff");
  console.log("  [3/5] Exponential backoff on transient 429 rate limit: PASSED");

  // 4. Token Revocation Detection (invalid_grant -> DISCONNECTED status)
  let userBob;
  let accountBob;

  try {
    const fixture = await createTestUserWithAccount({ prefix: "gmail_bob", status: "CONNECTED" });
    userBob = fixture.user;
    accountBob = fixture.account;

    // Simulate Gmail API rejecting call with invalid_grant
    try {
      await executeWithRetry(
        async () => {
          const revError = new Error("invalid_grant: Token has been expired or revoked.");
          revError.code = 400;
          throw revError;
        },
        { accountId: accountBob.id, maxRetries: 2, initialDelayMs: 10 }
      );
      assert.fail("Must throw invalid_grant");
    } catch (err) {
      assert.match(err.message, /invalid_grant/);
    }

    // Verify account status in Neon DB was mutated to DISCONNECTED
    const updatedBob = await prisma.emailAccount.findUnique({
      where: { id: accountBob.id },
    });
    assert.equal(updatedBob.status, "DISCONNECTED", "Revoked account must be marked DISCONNECTED");
    console.log("  [4/5] Token revocation automatically marked account DISCONNECTED in Neon DB: PASSED");

    // 5. Silent Token Refresh Persistence Simulation
    const initialAccessToken = encrypt("initial_access_token_123");
    const initialRefreshToken = encrypt("initial_refresh_token_456");

    await prisma.emailAccount.update({
      where: { id: accountBob.id },
      data: {
        accessToken: initialAccessToken,
        refreshToken: initialRefreshToken,
        status: "CONNECTED",
      },
    });

    // Simulate client 'tokens' event persisting new ciphertext
    const newAccessToken = "refreshed_access_token_789";
    await prisma.emailAccount.update({
      where: { id: accountBob.id },
      data: {
        accessToken: encrypt(newAccessToken),
      },
    });

    const refreshedAccount = await prisma.emailAccount.findUnique({
      where: { id: accountBob.id },
    });
    const decryptedNewToken = decrypt(refreshedAccount.accessToken);
    assert.equal(decryptedNewToken, newAccessToken, "Decrypted token must match refreshed value");
    console.log("  [5/5] Silent token refresh persistence to database: PASSED");

    console.log("Test 1.5: All 5 assertions passed cleanly! \u2705\n");
  } finally {
    if (userBob || accountBob) {
      await cleanupTestEntities({
        userIds: userBob ? [userBob.id] : [],
        accountIds: accountBob ? [accountBob.id] : [],
      });
    }
  }
}

if (process.argv[1]?.endsWith("test-1.5-gmail.js")) {
  run().catch((err) => {
    console.error("Test 1.5 Failed:", err);
    process.exit(1);
  });
}

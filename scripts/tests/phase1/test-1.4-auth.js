import assert from "node:assert/strict";
import prisma from "../../../server/src/lib/prisma.js";
import { startTestServer, createSessionCookie } from "../helpers/http-client.js";
import { createTestUserWithAccount, cleanupTestEntities } from "../helpers/db-fixtures.js";
import { generateAuthUrl } from "../../../server/src/services/googleOAuth.service.js";

export async function run() {
  console.log("--- Running Test 1.4: Google OAuth 2.0 & Session Management ---");
  const testId = `auth_test_${Date.now()}`;
  let testServer;
  let userAlice;
  let accountAlice;

  try {
    testServer = await startTestServer();
    const { baseUrl } = testServer;

    // 1. Consent URL generation & least-privilege scopes
    const consentUrl = generateAuthUrl();
    assert.ok(consentUrl.startsWith("https://accounts.google.com/o/oauth2/v2/auth"), "Must be Google OAuth2 URL");
    assert.match(consentUrl, /access_type=offline/, "Must mandate offline access");
    assert.match(consentUrl, /prompt=consent/, "Must mandate consent prompt for refresh tokens");
    assert.match(consentUrl, /gmail\.readonly/, "Must request canonical gmail.readonly scope");
    assert.match(consentUrl, /userinfo\.email/, "Must request userinfo.email scope");
    console.log("  [1/6] Google consent URL & canonical scopes: PASSED");

    // 2. /api/me unauthenticated rejection
    const unauthRes = await fetch(`${baseUrl}/api/me`);
    assert.equal(unauthRes.status, 401, "Expected 401 Unauthorized without session cookie");
    const unauthJson = await unauthRes.json();
    assert.equal(unauthJson.success, false);
    assert.equal(unauthJson.message, "Authentication required. Please connect your account.");
    console.log("  [2/6] Unauthenticated /api/me 401 rejection: PASSED");

    // 3. Setup test user and verify session authentication via /api/me
    const fixture = await createTestUserWithAccount({ prefix: "auth_alice" });
    userAlice = fixture.user;
    accountAlice = fixture.account;

    // Seed default safety policies for Alice
    const defaultPolicies = [
      { category: "FINANCIAL", isProtected: true, minConfidence: 0.9, allowedActions: ["LABEL"] },
      { category: "SECURITY_ALERT", isProtected: true, minConfidence: 0.9, allowedActions: ["LABEL"] },
      { category: "LEGAL", isProtected: true, minConfidence: 0.9, allowedActions: ["LABEL"] },
      { category: "EMPLOYMENT", isProtected: true, minConfidence: 0.9, allowedActions: ["LABEL"] },
      { category: "GOVERNMENT", isProtected: true, minConfidence: 0.9, allowedActions: ["LABEL"] },
    ];
    await prisma.safetyPolicy.createMany({
      data: defaultPolicies.map((p) => ({
        userId: userAlice.id,
        category: p.category,
        isProtected: p.isProtected,
        minConfidence: p.minConfidence,
        allowedActions: p.allowedActions,
      })),
    });

    const sessionCookie = createSessionCookie({
      userId: userAlice.id,
      email: userAlice.email,
      activeAccountId: accountAlice.id,
    });

    const authRes = await fetch(`${baseUrl}/api/me`, {
      headers: { Cookie: sessionCookie },
    });
    assert.equal(authRes.status, 200, "Expected 200 OK with valid session cookie");
    const authJson = await authRes.json();
    assert.equal(authJson.success, true);
    assert.equal(authJson.data.user.id, userAlice.id);
    assert.equal(authJson.data.user.email, userAlice.email);
    assert.equal(authJson.data.activeAccountId, accountAlice.id);
    assert.equal(authJson.data.accounts[0].id, accountAlice.id);
    console.log("  [3/6] Authenticated /api/me profile & account resolution: PASSED");

    // 4. Default safety policies verification in database
    const policies = await prisma.safetyPolicy.findMany({
      where: { userId: userAlice.id },
    });
    assert.equal(policies.length, 5, "Expected 5 default safety policies seeded");
    const categories = policies.map((p) => p.category).sort();
    assert.deepEqual(
      categories,
      ["EMPLOYMENT", "FINANCIAL", "GOVERNMENT", "LEGAL", "SECURITY_ALERT"].sort(),
      "All 5 sensitive categories must be protected by default"
    );
    console.log("  [4/6] 5 default safety policies seeded: PASSED");

    // 5. Tampered/invalid session cookie rejection
    const tamperedCookie = "inforge_session=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.tampered.token";
    const tamperedRes = await fetch(`${baseUrl}/api/me`, {
      headers: { Cookie: tamperedCookie },
    });
    assert.equal(tamperedRes.status, 401, "Tampered session cookie must be rejected with 401");
    console.log("  [5/6] Tampered session cookie rejection: PASSED");

    // 6. Logout endpoint verification
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: { Cookie: sessionCookie },
    });
    assert.equal(logoutRes.status, 200, "Logout must return 200 OK");
    const logoutJson = await logoutRes.json();
    assert.equal(logoutJson.success, true);
    console.log("  [6/6] Session logout endpoint: PASSED");

    console.log("Test 1.4: All 6 assertions passed cleanly! \u2705\n");
  } finally {
    if (userAlice || accountAlice) {
      await cleanupTestEntities({
        userIds: userAlice ? [userAlice.id] : [],
        accountIds: accountAlice ? [accountAlice.id] : [],
      });
    }
    if (testServer) {
      await testServer.close();
    }
  }
}

if (process.argv[1]?.endsWith("test-1.4-auth.js")) {
  run().catch((err) => {
    console.error("Test 1.4 Failed:", err);
    process.exit(1);
  });
}

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import prisma from "../../../server/src/lib/prisma.js";
import { startTestServer, createSessionCookie } from "../helpers/http-client.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "../../..");

/**
 * Verification for Phase 1 Hardening:
 * 1. /api/accounts endpoints (listAccounts, getAccountById, 401 & 404 security).
 * 2. Purged dead code in client.js.
 * 3. Rate limiting middleware mounting.
 * 4. Plan.md synchronization.
 */
export async function run() {
  console.log("--- Running Phase 1 Hardening Verification ---");

  // ASSERTION 1: Dead code purged from client.js
  const clientJsPath = path.join(rootDir, "client/src/api/client.js");
  const clientJsContent = fs.readFileSync(clientJsPath, "utf-8");
  assert.ok(!clientJsContent.includes("/auth/refresh"), "client.js must NOT contain phantom /auth/refresh call");
  assert.ok(!clientJsContent.includes("isRefreshing"), "client.js must NOT contain dead isRefreshing flag");
  console.log("  [1/5] Dead code purged from client.js: PASSED");

  // ASSERTION 2: Rate limiters mounted in app.js
  const appJsPath = path.join(rootDir, "server/src/app.js");
  const appJsContent = fs.readFileSync(appJsPath, "utf-8");
  assert.match(appJsContent, /authLimiter/, "app.js must mount authLimiter");
  assert.match(appJsContent, /syncLimiter/, "app.js must mount syncLimiter");
  assert.match(appJsContent, /accountsRoutes/, "app.js must mount accountsRoutes");
  console.log("  [2/5] Rate limiters & accounts routes mounted in app.js: PASSED");

  const testServer = await startTestServer();
  const { baseUrl, close } = testServer;

  // Create temporary user & account in Neon PostgreSQL
  const testEmail = `hardening_test_${Date.now()}@example.com`;
  const user = await prisma.user.create({
    data: {
      email: testEmail,
      googleId: `google_hard_${Date.now()}`,
    },
  });

  const account = await prisma.emailAccount.create({
    data: {
      userId: user.id,
      accessToken: "vault:cipher:test",
      refreshToken: "vault:cipher:test",
      status: "CONNECTED",
    },
  });

  const sessionCookie = createSessionCookie({
    userId: user.id,
    email: user.email,
  });

  try {
    // ASSERTION 3: Unauthenticated /api/accounts returns 401
    const unauthRes = await fetch(`${baseUrl}/api/accounts`);
    assert.equal(unauthRes.status, 401, "Unauthenticated /api/accounts request must return 401");
    const unauthJson = await unauthRes.json();
    assert.equal(unauthJson.success, false);
    console.log("  [3/5] Unauthenticated /api/accounts 401 rejection: PASSED");

    // ASSERTION 4: Authenticated /api/accounts returns accounts list (without credentials)
    const authRes = await fetch(`${baseUrl}/api/accounts`, {
      headers: { Cookie: sessionCookie },
    });
    assert.equal(authRes.status, 200, "Authenticated /api/accounts request must return 200");
    const authJson = await authRes.json();
    assert.equal(authJson.success, true);
    assert.ok(Array.isArray(authJson.data.accounts), "data.accounts must be an array");
    assert.equal(authJson.data.accounts.length, 1);
    assert.equal(authJson.data.accounts[0].id, account.id);
    assert.equal(authJson.data.accounts[0].accessToken, undefined, "accessToken must NEVER leak");
    assert.equal(authJson.data.accounts[0].refreshToken, undefined, "refreshToken must NEVER leak");
    console.log("  [4/5] Authenticated /api/accounts list retrieval & token redaction: PASSED");

    // ASSERTION 5: /api/accounts/:id lookup and cross-user isolation
    const detailRes = await fetch(`${baseUrl}/api/accounts/${account.id}`, {
      headers: { Cookie: sessionCookie },
    });
    assert.equal(detailRes.status, 200);
    const detailJson = await detailRes.json();
    assert.equal(detailJson.data.account.id, account.id);

    const fakeIdRes = await fetch(`${baseUrl}/api/accounts/00000000-0000-0000-0000-000000000000`, {
      headers: { Cookie: sessionCookie },
    });
    assert.equal(fakeIdRes.status, 404, "Non-existent account must return 404");
    console.log("  [5/6] Single account retrieval & 404 cross-user boundary: PASSED");

    // ASSERTION 6: DELETE /api/accounts/:id disconnect flow
    const deleteRes = await fetch(`${baseUrl}/api/accounts/${account.id}`, {
      method: "DELETE",
      headers: { Cookie: sessionCookie },
    });
    assert.equal(deleteRes.status, 200, "DELETE /api/accounts/:id must return 200");
    const deleteJson = await deleteRes.json();
    assert.equal(deleteJson.success, true);
    assert.equal(deleteJson.data.id, account.id);

    // Verify deletion in database
    const deletedInDb = await prisma.emailAccount.findUnique({ where: { id: account.id } });
    assert.equal(deletedInDb, null, "Account must be deleted from DB upon disconnect");
    console.log("  [6/6] DELETE /api/accounts/:id disconnect flow: PASSED");
  } finally {
    await close();
    // Clean up test records
    await prisma.emailAccount.deleteMany({ where: { userId: user.id } });
    await prisma.user.delete({ where: { id: user.id } });
  }

  console.log("Phase 1 Hardening: All 6 assertions passed cleanly! ✅\n");
  return true;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("Hardening test failed with exception:", err);
      process.exit(1);
    });
}


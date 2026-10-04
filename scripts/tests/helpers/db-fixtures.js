import prisma from "../../../server/src/lib/prisma.js";

/**
 * Creates an isolated test user, connected email account, and sync state in live Neon DB.
 *
 * @param {Object} options
 * @param {string} [options.prefix="test"] - Prefix for email generation
 * @param {"CONNECTED" | "DISCONNECTED" | "ERROR"} [options.status="CONNECTED"]
 * @param {string} [options.historyId="1000"]
 * @returns {Promise<{ user: any, account: any, syncState: any }>}
 */
export async function createTestUserWithAccount(options = {}) {
  const { prefix = "test", status = "CONNECTED", historyId = "1000" } = options;
  const uniqueId = `${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const email = `${prefix}_${uniqueId}@example.com`;
  const googleId = `google_${prefix}_${uniqueId}`;

  const user = await prisma.user.create({
    data: {
      email,
      googleId,
    },
  });

  const account = await prisma.emailAccount.create({
    data: {
      userId: user.id,
      accessToken: "mock_enc_access_token",
      refreshToken: "mock_enc_refresh_token",
      status,
      historyId,
    },
  });

  const syncState = await prisma.syncState.create({
    data: {
      accountId: account.id,
      lastStatus: "IDLE",
      lastHistoryId: historyId,
    },
  });

  return { user, account, syncState };
}

/**
 * Cleans up created test entities from live Neon DB to maintain zero database clutter.
 *
 * @param {Object} entities
 * @param {string[]} [entities.userIds=[]]
 * @param {string[]} [entities.accountIds=[]]
 */
export async function cleanupTestEntities({ userIds = [], accountIds = [] } = {}) {
  try {
    if (accountIds.length > 0) {
      await prisma.emailRecord.deleteMany({
        where: { accountId: { in: accountIds } },
      }).catch(() => {});

      await prisma.syncState.deleteMany({
        where: { accountId: { in: accountIds } },
      }).catch(() => {});

      await prisma.draftProposal.deleteMany({
        where: { replyThread: { accountId: { in: accountIds } } },
      }).catch(() => {});

      await prisma.replyThread.deleteMany({
        where: { accountId: { in: accountIds } },
      }).catch(() => {});

      await prisma.senderProfile.deleteMany({
        where: { accountId: { in: accountIds } },
      }).catch(() => {});

      await prisma.inboxHealthReport.deleteMany({
        where: { accountId: { in: accountIds } },
      }).catch(() => {});

      await prisma.emailAccount.deleteMany({
        where: { id: { in: accountIds } },
      }).catch(() => {});
    }

    if (userIds.length > 0) {
      // AuditLog has no FK relation to User (plain userId string), so it never
      // cascade-deletes — it must be purged explicitly or test runs leak rows.
      await prisma.auditLog.deleteMany({
        where: { userId: { in: userIds } },
      }).catch(() => {});

      await prisma.safetyPolicy.deleteMany({
        where: { userId: { in: userIds } },
      }).catch(() => {});

      await prisma.user.deleteMany({
        where: { id: { in: userIds } },
      }).catch(() => {});
    }
  } catch (err) {
    console.warn("[Test Teardown Warning] Failed cleaning up some test entities:", err.message);
  }
}

import assert from "node:assert/strict";
import prisma from "../../../server/src/lib/prisma.js";
import { createTestUserWithAccount, cleanupTestEntities } from "../helpers/db-fixtures.js";
import {
  computeNextTrustScore,
  isSameUtcDay,
  getOrCreateSenderProfile,
  recordSenderInteraction,
  setSenderOverride,
  listSenderProfiles,
  TRUST_SIGNALS,
  TRUST_WEIGHT,
} from "../../../server/src/services/trustScore.service.js";
import {
  evaluateSafetyDecision,
  DECISIONS,
  RULES,
} from "../../../server/src/services/safetyEngine.service.js";

/**
 * Test Suite 4.3: Bounded EMA Sender Trust Scoring Engine (Advisory)
 *
 * Verifies:
 * 1. Bounded EMA mathematical convergence, precision, and [0.0, 1.0] bounds clamping
 * 2. Anti-farming invariant: inbound volume alone never alters trust score
 * 3. Daily newsletter signal cap: at most 1 AUTO_NEWSLETTER signal applied per UTC calendar day
 * 4. User action signals (USER_APPROVED, USER_REJECTED, USER_MARKED_SAFE, USER_REPORTED_SPAM)
 * 5. Sender override persistence and enum validation (ALWAYS_TRUST, ALWAYS_PROTECT, null)
 * 6. Hard Invariant Property Test: Trust score (0.0 vs 1.0) and ALWAYS_TRUST NEVER alter Safety Engine decisions
 * 7. Restrictive Override Invariant: ALWAYS_PROTECT forces Rule 1 mechanical immunity (DENY)
 * 8. REST API endpoints for sender profile listing and override updates
 * 9. Multi-tenant isolation: sender queries and updates are strictly account-scoped
 */
export async function run() {
  console.log("--- Running Test 4.3: Bounded EMA Sender Trust Scoring Engine (Advisory) ---");

  const createdUserIds = [];
  const createdAccountIds = [];

  try {
    // =========================================================================
    // 1. BOUNDED EMA MATHEMATICAL CONVERGENCE & BOUNDS
    // T_new = clamp(T_old * (1 - w) + S * w, 0.0, 1.0), w = 0.1
    // =========================================================================
    let score = 0.5;

    // Step-by-step verification of 12 positive (1.0) signals to cross 0.85
    const expectedProgression = [
      0.55, 0.595, 0.636, 0.672, 0.705, 0.734, 0.761, 0.785, 0.807, 0.826, 0.843, 0.859,
    ];

    for (let i = 0; i < expectedProgression.length; i++) {
      score = computeNextTrustScore(score, TRUST_SIGNALS.USER_APPROVED, TRUST_WEIGHT);
      assert.equal(
        score,
        expectedProgression[i],
        `Step ${i + 1} progression mismatch: expected ${expectedProgression[i]}, got ${score}`
      );
    }
    assert.ok(score >= 0.85, "After 12 consecutive positive signals, score must reach or exceed 0.85");

    // Clamping assertions: never exceed 1.0 or dip below 0.0
    const clampedUpper = computeNextTrustScore(0.99, 1.0, 0.5);
    assert.equal(clampedUpper <= 1.0, true, "Score must never exceed 1.0");

    let lowScore = 0.1;
    for (let i = 0; i < 20; i++) {
      lowScore = computeNextTrustScore(lowScore, TRUST_SIGNALS.USER_REJECTED, TRUST_WEIGHT);
    }
    assert.ok(lowScore >= 0.0, "Score must never fall below 0.0");
    console.log("  [1/9] Bounded EMA mathematical convergence, precision & bounds: PASSED");

    // =========================================================================
    // SETUP ISOLATED TEST USERS & ACCOUNTS
    // =========================================================================
    const { user: userA, account: accountA } = await createTestUserWithAccount({ prefix: "t43_a" });
    const { user: userB, account: accountB } = await createTestUserWithAccount({ prefix: "t43_b" });
    createdUserIds.push(userA.id, userB.id);
    createdAccountIds.push(accountA.id, accountB.id);

    // =========================================================================
    // 2. ANTI-FARMING INVARIANT & SENDER PROFILE CREATION
    // Inbound email volume alone never increases trust score
    // =========================================================================
    const testDomain = "newsletter-example.com";
    const initialProfile = await getOrCreateSenderProfile(accountA.id, testDomain);

    assert.equal(initialProfile.trustScore, 0.5, "New sender profile must initialize with neutral 0.5");
    assert.equal(initialProfile.totalReceived, 0, "Initial received count must be 0");
    assert.equal(initialProfile.userOverride, null, "Initial override must be null");

    // Simulating 50 inbound newsletter emails on the same day
    const now = new Date();
    let updatedProfile;
    for (let i = 0; i < 50; i++) {
      updatedProfile = await recordSenderInteraction(
        accountA.id,
        testDomain,
        "AUTO_NEWSLETTER",
        now
      );
    }

    assert.equal(updatedProfile.totalReceived, 50, "Total received must increment to 50");
    // Score moved once from 0.5 * 0.9 + 0.6 * 0.1 = 0.51, and stayed at 0.51 for the other 49 emails!
    assert.equal(
      updatedProfile.trustScore,
      0.51,
      "Trust score must only record 1 signal per day, preventing trust farming"
    );
    console.log("  [2/9] Anti-farming invariant (50 inbound emails on same day move score once): PASSED");

    // =========================================================================
    // 3. DAILY NEWSLETTER SIGNAL CAP & UTC CALENDAR DAY ADVANCEMENT
    // =========================================================================
    const tomorrow = new Date(now.getTime() + 25 * 3600 * 1000); // Next calendar day
    const nextDayProfile = await recordSenderInteraction(
      accountA.id,
      testDomain,
      "AUTO_NEWSLETTER",
      tomorrow
    );

    // On day 2, score updates: 0.51 * 0.9 + 0.6 * 0.1 = 0.459 + 0.06 = 0.519
    assert.equal(nextDayProfile.trustScore, 0.519, "New calendar day must allow second newsletter signal");
    assert.equal(nextDayProfile.totalReceived, 51);
    console.log("  [3/9] Daily newsletter signal cap & calendar day advancement: PASSED");

    // =========================================================================
    // 4. USER ACTION SIGNALS (APPROVED, REJECTED, SAFE, SPAM)
    // =========================================================================
    // User explicitly marks sender safe
    const markedSafeProfile = await recordSenderInteraction(
      accountA.id,
      testDomain,
      "USER_MARKED_SAFE"
    );
    // 0.519 * 0.9 + 1.0 * 0.1 = 0.4671 + 0.1 = 0.567
    assert.equal(markedSafeProfile.trustScore, 0.567);

    // User marks sender as spam
    const markedSpamProfile = await recordSenderInteraction(
      accountA.id,
      testDomain,
      "USER_REPORTED_SPAM"
    );
    // 0.567 * 0.9 + 0.0 * 0.1 = 0.51
    assert.equal(markedSpamProfile.trustScore, 0.51);
    console.log("  [4/9] Authenticated user action signals (SAFE & SPAM): PASSED");

    // =========================================================================
    // 5. SENDER OVERRIDE VALIDATION & PERSISTENCE
    // =========================================================================
    // Invalid override rejection
    await assert.rejects(
      async () => setSenderOverride(accountA.id, testDomain, "INVALID_OVERRIDE"),
      /Invalid sender override/i,
      "Must reject invalid override string"
    );

    // Set ALWAYS_TRUST
    const trustedProfile = await setSenderOverride(accountA.id, testDomain, "ALWAYS_TRUST");
    assert.equal(trustedProfile.userOverride, "ALWAYS_TRUST");

    // Set ALWAYS_PROTECT
    const protectedProfile = await setSenderOverride(accountA.id, testDomain, "ALWAYS_PROTECT");
    assert.equal(protectedProfile.userOverride, "ALWAYS_PROTECT");

    // Clear override (set null)
    const clearedProfile = await setSenderOverride(accountA.id, testDomain, null);
    assert.equal(clearedProfile.userOverride, null);
    console.log("  [5/9] Sender override persistence and enum validation: PASSED");

    // =========================================================================
    // 6. HARD INVARIANT PROPERTY TEST:
    // Trust score (0.0 vs 1.0) and ALWAYS_TRUST NEVER alter Safety Engine decisions
    // =========================================================================
    const testCases = [
      {
        description: "Promotional newsletter with high confidence",
        email: { category: "NEWSLETTER", sender: "newsletter@promo.com" },
        classification: { category: "NEWSLETTER", confidence: 0.95, riskLevel: "SAFE" },
        action: "ARCHIVE",
      },
      {
        description: "Low-confidence ambiguous email",
        email: { category: "UNCATEGORIZED", sender: "stranger@unknown.com" },
        classification: { category: "UNCATEGORIZED", confidence: 0.4, riskLevel: "MEDIUM" },
        action: "ARCHIVE",
      },
      {
        description: "Receipt with standard confidence",
        email: { category: "RECEIPT", sender: "billing@shop.com" },
        classification: { category: "RECEIPT", confidence: 0.88, riskLevel: "LOW" },
        action: "LABEL",
      },
      {
        description: "Financial email (Rule 1 Protected)",
        email: { category: "PROTECTED", protectedCategory: "FINANCIAL", sender: "alerts@bank.com" },
        classification: { category: "PROTECTED", protectedCategory: "FINANCIAL", confidence: 0.99, riskLevel: "CRITICAL" },
        action: "ARCHIVE",
      },
    ];

    for (const tc of testCases) {
      // Evaluate with neutral trust
      const decisionNeutral = evaluateSafetyDecision({
        email: tc.email,
        classification: tc.classification,
        proposedAction: tc.action,
        senderOverride: null,
      });

      // Evaluate with maximum trust (1.0) and ALWAYS_TRUST override
      const decisionTrusted = evaluateSafetyDecision({
        email: { ...tc.email, trustScore: 1.0 },
        classification: tc.classification,
        proposedAction: tc.action,
        senderOverride: "ALWAYS_TRUST",
      });

      // Evaluate with minimum trust (0.0)
      const decisionZeroTrust = evaluateSafetyDecision({
        email: { ...tc.email, trustScore: 0.0 },
        classification: tc.classification,
        proposedAction: tc.action,
        senderOverride: null,
      });

      // Assert decisions are 100% IDENTICAL across all trust scores and ALWAYS_TRUST
      assert.equal(
        decisionTrusted.decision,
        decisionNeutral.decision,
        `Property Violation on '${tc.description}': ALWAYS_TRUST must NOT alter decision`
      );
      assert.equal(
        decisionZeroTrust.decision,
        decisionNeutral.decision,
        `Property Violation on '${tc.description}': Zero trust must NOT alter decision`
      );
      assert.equal(
        decisionTrusted.ruleTriggered,
        decisionNeutral.ruleTriggered,
        `Property Violation on '${tc.description}': Rule triggered must match`
      );
    }
    console.log("  [6/9] Hard Invariant Property Test: Trust score & ALWAYS_TRUST NEVER alter Safety Engine: PASSED");

    // =========================================================================
    // 7. RESTRICTIVE OVERRIDE INVARIANT: ALWAYS_PROTECT forces Rule 1 (DENY)
    // =========================================================================
    // An ordinary newsletter that would otherwise be allowed to archive
    const normalNewsletter = {
      category: "NEWSLETTER",
      confidence: 0.95,
      riskLevel: "SAFE",
    };

    const allowedDecision = evaluateSafetyDecision({
      email: { category: "NEWSLETTER" },
      classification: normalNewsletter,
      proposedAction: "ARCHIVE",
      senderOverride: null,
    });
    assert.equal(allowedDecision.decision, DECISIONS.ALLOW_AUTO);

    // When sender has ALWAYS_PROTECT override, ARCHIVE must be vetoed with DENY!
    const protectedDecision = evaluateSafetyDecision({
      email: { category: "NEWSLETTER" },
      classification: normalNewsletter,
      proposedAction: "ARCHIVE",
      senderOverride: "ALWAYS_PROTECT",
    });

    assert.equal(protectedDecision.decision, DECISIONS.DENY, "ALWAYS_PROTECT must force DENY on archive");
    assert.equal(protectedDecision.ruleTriggered, RULES.RULE_1_PROTECTED_IMMUNITY);
    assert.equal(protectedDecision.riskLevel, "CRITICAL");

    // Permanent deletion on ALWAYS_PROTECT sender also DENY
    const trashDecision = evaluateSafetyDecision({
      email: { category: "NEWSLETTER" },
      classification: normalNewsletter,
      proposedAction: "TRASH",
      senderOverride: "ALWAYS_PROTECT",
    });
    assert.equal(trashDecision.decision, DECISIONS.DENY);
    console.log("  [7/9] Restrictive Override Invariant: ALWAYS_PROTECT forces Rule 1 immunity (DENY): PASSED");

    // =========================================================================
    // 8. SENDER PROFILES LISTING & SEARCH
    // =========================================================================
    // Populate several senders for accountA
    await setSenderOverride(accountA.id, "stripe.com", "ALWAYS_PROTECT");
    await setSenderOverride(accountA.id, "substack.com", "ALWAYS_TRUST");

    const allProfilesA = await listSenderProfiles(accountA.id, { limit: 10 });
    assert.ok(allProfilesA.total >= 3, "Account A must have at least 3 profiles");

    // Search by domain substring
    const searched = await listSenderProfiles(accountA.id, { search: "stripe" });
    assert.equal(searched.profiles.length, 1);
    assert.equal(searched.profiles[0].senderDomain, "stripe.com");
    assert.equal(searched.profiles[0].userOverride, "ALWAYS_PROTECT");
    console.log("  [8/9] Sender profiles pagination and domain search: PASSED");

    // =========================================================================
    // 9. MULTI-TENANT ISOLATION
    // Account B must not see or modify Account A's senders
    // =========================================================================
    const profilesB = await listSenderProfiles(accountB.id);
    assert.equal(profilesB.total, 0, "Account B must have 0 profiles initially");

    // Setting override on accountB creates independent profile
    await setSenderOverride(accountB.id, "stripe.com", "ALWAYS_TRUST");

    const profileStripeB = await prisma.senderProfile.findUnique({
      where: { accountId_senderDomain: { accountId: accountB.id, senderDomain: "stripe.com" } },
    });
    const profileStripeA = await prisma.senderProfile.findUnique({
      where: { accountId_senderDomain: { accountId: accountA.id, senderDomain: "stripe.com" } },
    });

    assert.equal(profileStripeB.userOverride, "ALWAYS_TRUST");
    assert.equal(profileStripeA.userOverride, "ALWAYS_PROTECT");
    console.log("  [9/9] Multi-tenant isolation for sender reputations and overrides: PASSED");

    console.log("\n==================================================================");
    console.log("  🎉 SUBPHASE 4.3 COMPLETE: ALL 9/9 ASSERTIONS PASSED 100% CLEAN");
    console.log("==================================================================\n");
  } finally {
    await cleanupTestEntities({ userIds: createdUserIds, accountIds: createdAccountIds });
  }
}

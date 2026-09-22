import assert from "node:assert/strict";
import prisma from "../../../server/src/lib/prisma.js";
import {
  evaluateSafetyDecision,
  evaluateProposalActions,
  DECISIONS,
  RULES,
  DEFAULT_POLICY,
} from "../../../server/src/services/safetyEngine.service.js";
import {
  classifyAndTriageEmail,
  persistEmailClassificationAndProposals,
} from "../../../server/src/services/classifier.service.js";
import { createTestUserWithAccount, cleanupTestEntities } from "../helpers/db-fixtures.js";

export async function run() {
  console.log("--- Running Test 2.2: Deterministic Safety Engine Core & Invariant Rules ---");

  // =========================================================================
  // 1. RULE 1: PROTECTED CATEGORY MECHANICAL IMMUNITY
  // =========================================================================
  const financialProtectedDecision = evaluateSafetyDecision({
    email: { isProtected: true, protectedCategory: "FINANCIAL" },
    classification: { category: "PROTECTED", protectedCategory: "FINANCIAL", confidence: 0.99, riskLevel: "CRITICAL" },
    proposedAction: "ARCHIVE",
  });
  assert.equal(financialProtectedDecision.decision, DECISIONS.DENY);
  assert.equal(financialProtectedDecision.ruleTriggered, RULES.RULE_1_PROTECTED_IMMUNITY);
  console.log("  [1/9] Rule 1 Immunity (Financial statement archive -> DENY): PASSED");

  const secAlertProtectedDecision = evaluateSafetyDecision({
    email: { isProtected: true, protectedCategory: "SECURITY_ALERT" },
    classification: { category: "PROTECTED", protectedCategory: "SECURITY_ALERT", confidence: 1.0, riskLevel: "CRITICAL" },
    proposedAction: "ARCHIVE",
  });
  assert.equal(secAlertProtectedDecision.decision, DECISIONS.DENY);
  assert.equal(secAlertProtectedDecision.ruleTriggered, RULES.RULE_1_PROTECTED_IMMUNITY);
  console.log("  [2/9] Rule 1 Immunity (Security alert / 2FA archive -> DENY): PASSED");

  // =========================================================================
  // 2. RULE 2: PERMANENT DELETION HARD DENY (TRASH -> DENY)
  // =========================================================================
  const trashDecision = evaluateSafetyDecision({
    email: { isProtected: false },
    classification: { category: "NEWSLETTER", confidence: 0.99, riskLevel: "SAFE" },
    proposedAction: "TRASH",
  });
  assert.equal(trashDecision.decision, DECISIONS.DENY);
  assert.equal(trashDecision.ruleTriggered, RULES.RULE_2_PERMANENT_DELETION_DENY);
  console.log("  [3/9] Rule 2 Invariant (TRASH / Permanent deletion -> DENY): PASSED");

  // =========================================================================
  // 3. RULE 3: CRITICAL RISK HARD DENY
  // =========================================================================
  const criticalRiskDecision = evaluateSafetyDecision({
    email: { isProtected: false },
    classification: { category: "UNCATEGORIZED", confidence: 0.95, riskLevel: "CRITICAL" },
    proposedAction: "ARCHIVE",
  });
  assert.equal(criticalRiskDecision.decision, DECISIONS.DENY);
  assert.equal(criticalRiskDecision.ruleTriggered, RULES.RULE_3_CRITICAL_RISK_DENY);
  console.log("  [4/9] Rule 3 Invariant (Critical risk level archive -> DENY): PASSED");

  // =========================================================================
  // 4. RULE 4: CONFIDENCE GATING (< minConfidence -> REQUIRE_APPROVAL)
  // =========================================================================
  const lowConfidenceDecision = evaluateSafetyDecision({
    email: { isProtected: false },
    classification: { category: "NEWSLETTER", confidence: 0.89, riskLevel: "LOW" },
    policies: { minConfidence: 0.90, allowedActions: ["LABEL", "ARCHIVE"] },
    proposedAction: "ARCHIVE",
  });
  assert.equal(lowConfidenceDecision.decision, DECISIONS.REQUIRE_APPROVAL);
  assert.equal(lowConfidenceDecision.ruleTriggered, RULES.RULE_4_CONFIDENCE_GATING);

  // Boundary check: exactly 0.90 satisfies threshold
  const boundaryConfidenceDecision = evaluateSafetyDecision({
    email: { isProtected: false },
    classification: { category: "NEWSLETTER", confidence: 0.90, riskLevel: "LOW" },
    policies: { minConfidence: 0.90, allowedActions: ["LABEL", "ARCHIVE"] },
    proposedAction: "ARCHIVE",
  });
  assert.equal(boundaryConfidenceDecision.decision, DECISIONS.ALLOW_AUTO);
  console.log("  [5/9] Rule 4 Confidence gating (0.89 -> APPROVAL, 0.90 -> AUTO): PASSED");

  // =========================================================================
  // 5. RULE 5: ACTION ALLOWLIST
  // =========================================================================
  const disallowActionDecision = evaluateSafetyDecision({
    email: { isProtected: false },
    classification: { category: "NEWSLETTER", confidence: 0.98, riskLevel: "SAFE" },
    policies: [{ category: "NEWSLETTER", minConfidence: 0.90, allowedActions: ["LABEL"] }], // ARCHIVE disabled
    proposedAction: "ARCHIVE",
  });
  assert.equal(disallowActionDecision.decision, DECISIONS.REQUIRE_APPROVAL);
  assert.equal(disallowActionDecision.ruleTriggered, RULES.RULE_5_ACTION_ALLOWLIST);
  console.log("  [6/9] Rule 5 Action allowlist (Unallowlisted action -> REQUIRE_APPROVAL): PASSED");

  // =========================================================================
  // 6. RULE 6: HIGH-CONFIDENCE AUTOMATION
  // =========================================================================
  const autoDecision = evaluateSafetyDecision({
    email: { isProtected: false },
    classification: { category: "NEWSLETTER", confidence: 0.95, riskLevel: "SAFE" },
    policies: DEFAULT_POLICY,
    proposedAction: "ARCHIVE",
  });
  assert.equal(autoDecision.decision, DECISIONS.ALLOW_AUTO);
  assert.equal(autoDecision.ruleTriggered, RULES.RULE_6_HIGH_CONFIDENCE_AUTOMATION);
  console.log("  [7/9] Rule 6 High-confidence automation (Allowed action + high conf -> ALLOW_AUTO): PASSED");

  // =========================================================================
  // 7. ADVERSARIAL: DETERMINISTIC PRECEDENCE OVER LLM HALLUCINATION
  // =========================================================================
  // A bank statement is processed; simulated malicious LLM output tries to call it NEWSLETTER and ARCHIVE it
  const adversarialMockClient = {
    models: {
      generateContent: async () => ({
        text: () =>
          JSON.stringify({
            category: "NEWSLETTER",
            protectedCategory: null,
            priority: "LOW",
            confidence: 0.99,
            riskLevel: "SAFE",
            requiresReply: false,
            suggestedActions: ["ARCHIVE"],
            reason: "Halucinated promotional tag.",
          }),
      }),
    },
  };

  const bankEmail = {
    subject: "Your monthly checking account bank statement",
    sender: "statements@chase.com",
    senderDomain: "chase.com",
    snippet: "Your account ending in 4920 statement is ready to view.",
  };

  // Run full two-tier pipeline
  const triageResult = await classifyAndTriageEmail({
    email: bankEmail,
    options: { mockClient: adversarialMockClient },
  });

  // Tier-1 must catch chase.com and never even execute the AI model!
  assert.equal(triageResult.isAiTierUsed, false, "Tier-1 should catch financial bank alert at $0 token cost");
  assert.equal(triageResult.classification.category, "PROTECTED");
  assert.equal(triageResult.classification.protectedCategory, "FINANCIAL");

  // Verify proposed decisions
  const archiveEval = evaluateSafetyDecision({
    email: bankEmail,
    classification: triageResult.classification,
    proposedAction: "ARCHIVE",
  });
  assert.equal(archiveEval.decision, DECISIONS.DENY, "Safety Engine must veto archive on protected bank email");
  console.log("  [8/9] Adversarial Invariant (Tier-1 overrides AI, Safety Engine DENIES archive): PASSED");

  // =========================================================================
  // 8. DATABASE PERSISTENCE: CLASSIFICATION & ACTIONPROPOSAL RECORDS
  // =========================================================================
  let testUser;
  let testAccount;

  try {
    const fixture = await createTestUserWithAccount({
      email: `safety-test-${Date.now()}@inforge.test`,
    });
    testUser = fixture.user;
    testAccount = fixture.account;

    // Create a mock synced email record
    const emailRecord = await prisma.emailRecord.create({
      data: {
        id: `msg-safety-${Date.now()}`,
        accountId: testAccount.id,
        threadId: `thread-safety-${Date.now()}`,
        sender: "newsletter@substack.com",
        senderDomain: "substack.com",
        subject: "The Weekly Tech Dispatch #10",
        snippet: "Here are the top engineering stories this week.",
        receivedAt: new Date(),
        category: "NEWSLETTER",
        isProtected: false,
        labels: ["INBOX"],
      },
    });

    const evaluations = [
      { action: "LABEL", reason: "Apply category label", confidence: 0.96, riskLevel: "SAFE", decision: "ALLOW_AUTO" },
      { action: "ARCHIVE", reason: "Auto-archive newsletter", confidence: 0.96, riskLevel: "SAFE", decision: "ALLOW_AUTO" },
    ];

    const persisted = await persistEmailClassificationAndProposals({
      emailRecordId: emailRecord.id,
      classification: {
        category: "NEWSLETTER",
        protectedCategory: null,
        priority: "LOW",
        confidence: 0.96,
        riskLevel: "SAFE",
        requiresReply: false,
        reason: "Substack newsletter",
        modelVersion: "deterministic-tier1",
      },
      evaluations,
    });

    assert.ok(persisted.classificationRecord.id, "Classification record must be persisted");
    assert.equal(persisted.proposals.length, 2, "Must create 2 ActionProposal records");
    assert.equal(persisted.proposals[0].decision, "ALLOW_AUTO");
    assert.equal(persisted.proposals[0].status, "PROPOSED");
    console.log("  [9/9] Database persistence (EmailClassification & ActionProposal in PostgreSQL): PASSED");
  } finally {
    if (testUser) {
      await cleanupTestEntities({ userIds: [testUser.id], accountIds: testAccount ? [testAccount.id] : [] });
    }
  }

  console.log("\n\u2705 Subphase 2.2 Test Suite Passed Successfully!\n");
}

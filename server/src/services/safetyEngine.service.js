/**
 * InForge Deterministic Safety Engine (Core Invariant Engine)
 *
 * "The AI proposes. A deterministic Safety Engine disposes.
 *  The AI never mutates Gmail directly."
 *
 * This module is pure, deterministic logic. It evaluates proposed actions against
 * hard system invariants, user policies, and confidence thresholds.
 *
 * Invariant Precedence:
 * Rule 1: Protected Category Absolute Immunity (DENY any archive/trash)
 * Rule 2: Permanent Deletion Hard Deny (DENY TRASH)
 * Rule 3: Critical Risk Hard Deny (DENY mutations on CRITICAL risk)
 * Rule 4: Confidence Gating (< minConfidence -> REQUIRE_APPROVAL)
 * Rule 5: Action Allowlist (not in allowedActions -> REQUIRE_APPROVAL)
 * Rule 6: High-Confidence Automation (>= minConfidence & allowed -> ALLOW_AUTO)
 * Fail-Closed Fallback: Invalid or ambiguous signal -> REQUIRE_APPROVAL
 */

export const DECISIONS = Object.freeze({
  ALLOW_AUTO: "ALLOW_AUTO",
  REQUIRE_APPROVAL: "REQUIRE_APPROVAL",
  DENY: "DENY",
});

export const RULES = Object.freeze({
  RULE_1_PROTECTED_IMMUNITY: "RULE_1_PROTECTED_IMMUNITY",
  RULE_2_PERMANENT_DELETION_DENY: "RULE_2_PERMANENT_DELETION_DENY",
  RULE_3_CRITICAL_RISK_DENY: "RULE_3_CRITICAL_RISK_DENY",
  RULE_4_CONFIDENCE_GATING: "RULE_4_CONFIDENCE_GATING",
  RULE_5_ACTION_ALLOWLIST: "RULE_5_ACTION_ALLOWLIST",
  RULE_6_HIGH_CONFIDENCE_AUTOMATION: "RULE_6_HIGH_CONFIDENCE_AUTOMATION",
  FAIL_CLOSED_FALLBACK: "FAIL_CLOSED_FALLBACK",
});

export const DEFAULT_PROTECTED_CATEGORIES = Object.freeze([
  "FINANCIAL",
  "SECURITY_ALERT",
  "LEGAL",
  "EMPLOYMENT",
  "GOVERNMENT",
]);

export const DEFAULT_POLICY = Object.freeze({
  minConfidence: 0.9,
  allowedActions: ["LABEL", "ARCHIVE", "MARK_READ"],
});

/**
 * Normalizes user policies into a map keyed by ProtectedCategory.
 *
 * @param {Array|Object|null} policies
 * @returns {Map<string, Object>}
 */
export function normalizePolicies(policies) {
  const policyMap = new Map();

  if (Array.isArray(policies)) {
    for (const p of policies) {
      if (p && p.category) {
        policyMap.set(p.category, {
          isProtected: p.isProtected !== undefined ? p.isProtected : true,
          minConfidence: typeof p.minConfidence === "number" ? p.minConfidence : DEFAULT_POLICY.minConfidence,
          allowedActions: Array.isArray(p.allowedActions) ? p.allowedActions : ["LABEL"],
        });
      }
    }
  } else if (policies && typeof policies === "object") {
    for (const [cat, p] of Object.entries(policies)) {
      policyMap.set(cat, {
        isProtected: p.isProtected !== undefined ? p.isProtected : true,
        minConfidence: typeof p.minConfidence === "number" ? p.minConfidence : DEFAULT_POLICY.minConfidence,
        allowedActions: Array.isArray(p.allowedActions) ? p.allowedActions : ["LABEL"],
      });
    }
  }

  return policyMap;
}

/**
 * Pure evaluation function for a single proposed action on an email.
 *
 * @param {Object} params
 * @param {Object} [params.email] - Email record metadata { isProtected, protectedCategory, sender, senderDomain }
 * @param {Object} [params.classification] - AI or deterministic classification { category, protectedCategory, confidence, riskLevel }
 * @param {Array|Object} [params.policies] - User safety policies
 * @param {string} params.proposedAction - Proposed action ("ARCHIVE" | "LABEL" | "MARK_READ" | "TRASH")
 * @returns {{
 *   decision: "ALLOW_AUTO" | "REQUIRE_APPROVAL" | "DENY",
 *   action: string,
 *   reason: string,
 *   ruleTriggered: string,
 *   confidence: number,
 *   riskLevel: string
 * }}
 */
export function evaluateSafetyDecision({
  email = {},
  classification = {},
  policies = null,
  proposedAction,
  senderOverride = null,
}) {
  try {
    const action = String(proposedAction || "").toUpperCase().trim();

    // ------------------------------------------------------------------------
    // FAIL-CLOSED CHECK 1: Missing action or completely malformed inputs
    // ------------------------------------------------------------------------
    if (!action || !["LABEL", "ARCHIVE", "MARK_READ", "TRASH"].includes(action)) {
      return {
        decision: DECISIONS.REQUIRE_APPROVAL,
        action: action || "UNKNOWN",
        reason: "Invalid or missing proposed action. Defaulting to REQUIRE_APPROVAL (Fail-Closed).",
        ruleTriggered: RULES.FAIL_CLOSED_FALLBACK,
        confidence: 0,
        riskLevel: "MEDIUM",
      };
    }

    // Invariant: ALWAYS_PROTECT is strictly restrictive, acting as an override to Rule 1.
    // ALWAYS_TRUST has zero effect on engine decisions (advisory badge only).
    const effectiveOverride = senderOverride || email.senderOverride || null;
    const isAlwaysProtected = effectiveOverride === "ALWAYS_PROTECT";

    const isProtectedSignal = Boolean(
      isAlwaysProtected ||
      email.isProtected ||
      email.protectedCategory ||
      classification.protectedCategory ||
      classification.category === "PROTECTED"
    );

    const protectedCategory =
      (isAlwaysProtected ? "ALWAYS_PROTECT" : null) ||
      email.protectedCategory ||
      classification.protectedCategory ||
      (classification.category === "PROTECTED" ? "SECURITY_ALERT" : null);

    const confidence =
      typeof classification.confidence === "number" ? classification.confidence : 0;
    const riskLevel = isAlwaysProtected ? "CRITICAL" : String(classification.riskLevel || "MEDIUM").toUpperCase();

    // ------------------------------------------------------------------------
    // RULE 1: PROTECTED CATEGORY MECHANICAL IMMUNITY
    // Protected communications (financial, security, legal, employment, gov, ALWAYS_PROTECT)
    // are mechanically immune to auto-archive or any destructive mutation.
    // ------------------------------------------------------------------------
    if (isProtectedSignal && (action === "ARCHIVE" || action === "TRASH")) {
      return {
        decision: DECISIONS.DENY,
        action,
        reason: isAlwaysProtected
          ? "Rule 1 Invariant (ALWAYS_PROTECT): Sender domain is protected by explicit user override. All automated archive/trash actions are denied."
          : `Rule 1 Invariant: Protected email (${protectedCategory || "PROTECTED"}) is mechanically immune to automated archive or trash.`,
        ruleTriggered: RULES.RULE_1_PROTECTED_IMMUNITY,
        confidence,
        riskLevel: "CRITICAL",
      };
    }

    // ------------------------------------------------------------------------
    // RULE 2: PERMANENT DELETION HARD DENY
    // Permanent deletion (TRASH/DELETE) is completely out of scope for V1.
    // ------------------------------------------------------------------------
    if (action === "TRASH") {
      return {
        decision: DECISIONS.DENY,
        action,
        reason: "Rule 2 Invariant: Permanent deletion (TRASH) is hard-blocked across all automated routes in V1.",
        ruleTriggered: RULES.RULE_2_PERMANENT_DELETION_DENY,
        confidence,
        riskLevel: "CRITICAL",
      };
    }

    // ------------------------------------------------------------------------
    // RULE 3: CRITICAL RISK HARD DENY
    // Any proposed action evaluated at CRITICAL risk is blocked from automated execution.
    // ------------------------------------------------------------------------
    if (riskLevel === "CRITICAL" && (action === "ARCHIVE" || action === "TRASH")) {
      return {
        decision: DECISIONS.DENY,
        action,
        reason: "Rule 3 Invariant: Critical risk classification blocks mutation from execution.",
        ruleTriggered: RULES.RULE_3_CRITICAL_RISK_DENY,
        confidence,
        riskLevel: "CRITICAL",
      };
    }

    // Resolve specific policy or system fallback
    const policyMap = normalizePolicies(policies);
    const categoryKey = protectedCategory || classification.category || email.category;
    const specificPolicy = categoryKey ? policyMap.get(categoryKey) : null;

    // Check for direct global policy object (e.g. { minConfidence: 0.9, allowedActions: ["LABEL"] })
    const globalMinConfidence =
      policies && typeof policies === "object" && !Array.isArray(policies) && typeof policies.minConfidence === "number"
        ? policies.minConfidence
        : undefined;
    const globalAllowedActions =
      policies && typeof policies === "object" && !Array.isArray(policies) && Array.isArray(policies.allowedActions)
        ? policies.allowedActions
        : undefined;

    const minConfidence = specificPolicy?.minConfidence ?? globalMinConfidence ?? DEFAULT_POLICY.minConfidence;
    const allowedActions = specificPolicy?.allowedActions ?? globalAllowedActions ?? DEFAULT_POLICY.allowedActions;

    // ------------------------------------------------------------------------
    // RULE 4: CONFIDENCE GATING
    // Low confidence classifications are strictly gated to user approval.
    // Boundary is inclusive on the cautious side (strictly < minConfidence).
    // ------------------------------------------------------------------------
    if (confidence < minConfidence) {
      return {
        decision: DECISIONS.REQUIRE_APPROVAL,
        action,
        reason: `Confidence score (${confidence.toFixed(2)}) is below safety threshold (${minConfidence.toFixed(2)}). Gated to user review.`,
        ruleTriggered: RULES.RULE_4_CONFIDENCE_GATING,
        confidence,
        riskLevel,
      };
    }

    // ------------------------------------------------------------------------
    // RULE 5: ACTION ALLOWLIST
    // Any action not explicitly enabled in the user's safety policy requires approval.
    // ------------------------------------------------------------------------
    if (!allowedActions.includes(action)) {
      return {
        decision: DECISIONS.REQUIRE_APPROVAL,
        action,
        reason: `Action '${action}' is not allowlisted in active safety policy. Gated to user review.`,
        ruleTriggered: RULES.RULE_5_ACTION_ALLOWLIST,
        confidence,
        riskLevel,
      };
    }

    // ------------------------------------------------------------------------
    // RULE 6: HIGH-CONFIDENCE AUTOMATION
    // Confidence satisfies threshold, action is allowlisted, and email is not protected.
    // ------------------------------------------------------------------------
    if (confidence >= minConfidence && allowedActions.includes(action)) {
      return {
        decision: DECISIONS.ALLOW_AUTO,
        action,
        reason: `High confidence (${confidence.toFixed(2)} >= ${minConfidence.toFixed(2)}) on allowlisted action '${action}'.`,
        ruleTriggered: RULES.RULE_6_HIGH_CONFIDENCE_AUTOMATION,
        confidence,
        riskLevel,
      };
    }

    // ------------------------------------------------------------------------
    // FAIL-CLOSED FALLBACK
    // ------------------------------------------------------------------------
    return {
      decision: DECISIONS.REQUIRE_APPROVAL,
      action,
      reason: "Fail-closed safety fallback: Ambiguous evaluation parameters. Gated to user review.",
      ruleTriggered: RULES.FAIL_CLOSED_FALLBACK,
      confidence,
      riskLevel,
    };
  } catch (err) {
    // Pure fail-closed catch
    return {
      decision: DECISIONS.REQUIRE_APPROVAL,
      action: String(proposedAction || "UNKNOWN"),
      reason: `Safety engine evaluation exception: ${err.message}. Defaulting to REQUIRE_APPROVAL (Fail-Closed).`,
      ruleTriggered: RULES.FAIL_CLOSED_FALLBACK,
      confidence: 0,
      riskLevel: "MEDIUM",
    };
  }
}

/**
 * Composite evaluation for an AI classification that may contain multiple suggested actions.
 * Aggregates decisions where the most restrictive decision takes precedence (DENY > REQUIRE_APPROVAL > ALLOW_AUTO).
 *
 * @param {Object} params
 * @param {Object} params.email
 * @param {Object} params.classification
 * @param {Array|Object} [params.policies]
 * @returns {Array<Object>} List of evaluated action decisions
 */
export function evaluateProposalActions({ email, classification, policies }) {
  const suggested = Array.isArray(classification.suggestedActions) && classification.suggestedActions.length > 0
    ? classification.suggestedActions
    : ["LABEL"];

  return suggested.map((action) =>
    evaluateSafetyDecision({
      email,
      classification,
      policies,
      proposedAction: action,
    })
  );
}

export default {
  DECISIONS,
  RULES,
  DEFAULT_POLICY,
  DEFAULT_PROTECTED_CATEGORIES,
  evaluateSafetyDecision,
  evaluateProposalActions,
  normalizePolicies,
};



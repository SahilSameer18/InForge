import prisma from "../lib/prisma.js";
import { classifyEmailWithAI } from "./gemini.service.js";
import { evaluateProposalActions } from "./safetyEngine.service.js";
import { getClassifyQueue } from "./queue.service.js";
import { JITTER_BACKOFF } from "../config/queue.config.js";

/**
 * InForge Tier-1 & Tier-2 Hybrid Email Classifier & Safety Engine Bridge
 *
 * Tier-1 Deterministic Regex runs first at $0 token cost.
 * Tier-2 Gemini AI is invoked strictly for UNCATEGORIZED emails.
 * Safety Engine deterministically evaluates proposed actions against hard invariants.
 */

// ============================================================================
// CONSTANTS & REGEX DEFINITIONS
// ============================================================================

// Rule 1: Protected Sub-Categories
const REGEX_SECURITY_ALERT =
  /(password reset|security alert|verification code|one-time password|\botp\b|2fa|two-factor|sign-in attempt|suspicious activity|unauthorized access|new login|access code|confirm your identity)/i;

const SENDER_SECURITY = [
  "security@",
  "accounts.google.com",
  "account-security-noreply@accountprotection.microsoft.com",
  "no-reply@auth0.com",
  "no-reply@verify.",
  "auth@",
];

const REGEX_FINANCIAL =
  /(bank statement|tax return|\birs\b|\bw-2\b|\b1099\b|wire transfer|direct deposit|account balance|credit card statement|credit score|mortgage statement|investment portfolio|brokerage statement|overdraft notice)/i;

const DOMAINS_FINANCIAL = [
  "chase.com",
  "bankofamerica.com",
  "wellsfargo.com",
  "fidelity.com",
  "vanguard.com",
  "schwab.com",
  "citi.com",
  "capitalone.com",
  "americanexpress.com",
  "usbank.com",
  "barclays.com",
];

const REGEX_LEGAL =
  /(court notice|subpoena|legal agreement|summons|government notice|\buscis\b|passport renewal|social security|terms of service update|privacy policy update|settlement notice|litigation)/i;

// Routine "we changed our terms / privacy policy" reminders sent in bulk by platforms (Google, YouTube,
// Microsoft, OpenAI...). They mention terms/policies but are not legal documents addressed to the user.
const REGEX_POLICY_NOTICE =
  /(terms of (service|use)|terms and policies|privacy (policy|settings|notice)|community guidelines|cookie policy|(quarterly|annual) reminder|policy update|updates? to (our|the) (terms|polic)|updated terms)/i;

// Any of these means a real legal matter: the policy-notice carve-out must NOT apply.
const REGEX_HARD_LEGAL =
  /(court|subpoena|summons|litigation|lawsuit|attorney|lawyer|legal proceeding|legal action|nda|contract|settlement|arbitration|judgment|hearing date)/i;

const REGEX_EMPLOYMENT =
  /(offer letter|employment contract|severance agreement|\bw-4\b|paystub|payroll summary|equity grant|benefits enrollment|compensation statement)/i;

const REGEX_GOVERNMENT =
  /(dmv notice|voter registration|tax assessment|property tax|jury duty|citation|traffic ticket|social security administration)/i;

// Rule 2: Receipts & Transactions
const REGEX_RECEIPT_SUBJECT =
  /\b(order confirmation|receipt|invoice|payment received|billing statement|subscription renewed|your purchase|shipping confirmation|track your package|ticket confirmation|booking confirmation|your order of|payment receipt)\b/i;

const DOMAINS_TRANSACTIONAL = [
  "stripe.com",
  "paypal.com",
  "square.com",
  "amazon.com",
  "shopify.com",
  "uber.com",
  "lyft.com",
  "doordash.com",
  "steampowered.com",
  "apple.com",
];

const PREFIXES_RECEIPT_SENDER = [
  "receipts@",
  "billing@",
  "invoices@",
  "orders@",
  "no-reply@amazon.com",
];

// Rule 3: Newsletters & Bulk
const DOMAINS_ESP = [
  "substack.com",
  "mailchimp.com",
  "medium.com",
  "convertkit.com",
  "beehiiv.com",
  "sendgrid.net",
  "constantcontact.com",
  "campaign-archive.com",
  "buttondown.email",
  "ghost.io",
];

const REGEX_NEWSLETTER_SUBJECT =
  /(weekly digest|newsletter|daily brief|edition #\d+|issue #\d+)/i;

// Rule 4: Automated System Senders (Exclusion for Personal)
const AUTOMATED_SENDER_PREFIXES = [
  "no-reply@",
  "noreply@",
  "notifications@",
  "support@",
  "mailer-daemon@",
  "system@",
  "alerts@",
  "do-not-reply@",
];

const CONSUMER_WEBMAIL_DOMAINS = [
  "gmail.com",
  "outlook.com",
  "yahoo.com",
  "icloud.com",
  "hotmail.com",
  "proton.me",
  "protonmail.com",
  "me.com",
  "live.com",
  "aol.com",
];

// ============================================================================
// CLASSIFICATION LOGIC
// ============================================================================

/**
 * Classifies an email deterministically using strict regex, sender domain,
 * and header inspection.
 *
 * @param {Object} email
 * @param {string} [email.subject]
 * @param {string} [email.sender]
 * @param {string} [email.senderDomain]
 * @param {string} [email.snippet]
 * @param {boolean} [email.hasUnsubscribe]
 * @param {string | null} [email.listUnsubscribe]
 * @param {string | null} [email.precedence]
 * @returns {{
 *   category: "PROTECTED" | "RECEIPT" | "NEWSLETTER" | "PERSONAL" | "UNCATEGORIZED",
 *   isProtected: boolean,
 *   protectedCategory: "FINANCIAL" | "SECURITY_ALERT" | "LEGAL" | "EMPLOYMENT" | "GOVERNMENT" | null,
 *   confidence: number,
 *   reason: string
 * }}
 */
export function classifyEmail(email = {}) {
  const subject = String(email.subject || "").trim();
  const sender = String(email.sender || "").toLowerCase().trim();
  const senderDomain = String(email.senderDomain || "").toLowerCase().trim();
  const snippet = String(email.snippet || "").trim();
  const hasUnsubscribe = Boolean(email.hasUnsubscribe || email.listUnsubscribe);
  const precedence = String(email.precedence || "").toLowerCase().trim();

  const combinedText = `${subject} ${snippet}`;

  // --------------------------------------------------------------------------
  // RULE 1: PROTECTED (Highest Precedence - ALWAYS WINS)
  // Even if an email has List-Unsubscribe or says 'receipt', security/financial
  // and statutory communications must never be auto-mutated or bulk-archived.
  // --------------------------------------------------------------------------

  // 1a. SECURITY_ALERT
  const isSecuritySender = SENDER_SECURITY.some(
    (prefixOrDomain) => sender.includes(prefixOrDomain) || senderDomain.includes(prefixOrDomain)
  );
  if (REGEX_SECURITY_ALERT.test(combinedText) || isSecuritySender) {
    return {
      category: "PROTECTED",
      isProtected: true,
      protectedCategory: "SECURITY_ALERT",
      confidence: 1.0,
      reason: "Security alert or authentication token detected",
    };
  }

  // 1b. FINANCIAL
  const isFinancialDomain = DOMAINS_FINANCIAL.some(
    (d) => senderDomain === d || senderDomain.endsWith(`.${d}`)
  );
  if (REGEX_FINANCIAL.test(combinedText) || isFinancialDomain) {
    return {
      category: "PROTECTED",
      isProtected: true,
      protectedCategory: "FINANCIAL",
      confidence: 1.0,
      reason: "Financial institution communication or tax document detected",
    };
  }

  // 1b-bis. Routine policy/terms reminders are bulk notifications, not protected legal mail. Security and
  // financial signals were already evaluated above and keep absolute precedence; any hard-legal keyword
  // disables this carve-out so genuine legal notices stay protected.
  if (REGEX_POLICY_NOTICE.test(combinedText) && !REGEX_HARD_LEGAL.test(combinedText)) {
    return {
      category: "NEWSLETTER",
      isProtected: false,
      protectedCategory: null,
      confidence: 0.9,
      reason: "Routine policy or terms reminder sent in bulk",
    };
  }

  // 1c. LEGAL
  if (REGEX_LEGAL.test(combinedText)) {
    return {
      category: "PROTECTED",
      isProtected: true,
      protectedCategory: "LEGAL",
      confidence: 1.0,
      reason: "Legal notice, court proceeding, or statutory agreement detected",
    };
  }

  // 1d. EMPLOYMENT
  if (REGEX_EMPLOYMENT.test(combinedText)) {
    return {
      category: "PROTECTED",
      isProtected: true,
      protectedCategory: "EMPLOYMENT",
      confidence: 1.0,
      reason: "Employment contract or payroll record detected",
    };
  }

  // 1e. GOVERNMENT
  const isGovDomain =
    senderDomain.endsWith(".gov") ||
    senderDomain.includes("dmv.") ||
    senderDomain === "usps.com" ||
    senderDomain.endsWith(".usps.com");
  if (REGEX_GOVERNMENT.test(combinedText) || isGovDomain) {
    return {
      category: "PROTECTED",
      isProtected: true,
      protectedCategory: "GOVERNMENT",
      confidence: 1.0,
      reason: "Government agency correspondence detected",
    };
  }

  // --------------------------------------------------------------------------
  // RULE 2: RECEIPT
  // Transactional receipts, orders, invoices, and shipment tracking.
  // --------------------------------------------------------------------------
  const isTransactionalDomain = DOMAINS_TRANSACTIONAL.some(
    (d) => senderDomain === d || senderDomain.endsWith(`.${d}`)
  );
  const isReceiptPrefix = PREFIXES_RECEIPT_SENDER.some((p) => sender.includes(p));

  if (REGEX_RECEIPT_SUBJECT.test(subject) || isReceiptPrefix || (isTransactionalDomain && REGEX_RECEIPT_SUBJECT.test(combinedText))) {
    return {
      category: "RECEIPT",
      isProtected: false,
      protectedCategory: null,
      confidence: 0.95,
      reason: "Transactional receipt or billing document detected",
    };
  }

  // --------------------------------------------------------------------------
  // RULE 3: NEWSLETTER
  // Bulk mailing lists, newsletters, marketing digests, and ESP platform sends.
  // --------------------------------------------------------------------------
  const isEspDomain = DOMAINS_ESP.some(
    (d) => senderDomain === d || senderDomain.endsWith(`.${d}`)
  );
  const isBulkPrecedence = precedence === "bulk" || precedence === "list";

  if (hasUnsubscribe || isBulkPrecedence || isEspDomain || REGEX_NEWSLETTER_SUBJECT.test(subject)) {
    return {
      category: "NEWSLETTER",
      isProtected: false,
      protectedCategory: null,
      confidence: 0.95,
      reason: "Bulk newsletter or mailing list headers detected",
    };
  }

  // --------------------------------------------------------------------------
  // RULE 4: PERSONAL
  // Direct human conversation without automated bulk/transactional headers.
  // --------------------------------------------------------------------------
  const isAutomatedSender = AUTOMATED_SENDER_PREFIXES.some((prefix) =>
    sender.includes(prefix)
  );

  const isThreadReply = /^re:\s*/i.test(subject) || /^fwd:\s*/i.test(subject);
  const isConsumerWebmail = CONSUMER_WEBMAIL_DOMAINS.includes(senderDomain);

  if (!isAutomatedSender && (isThreadReply || (isConsumerWebmail && !hasUnsubscribe))) {
    return {
      category: "PERSONAL",
      isProtected: false,
      protectedCategory: null,
      confidence: 0.90,
      reason: "Direct interpersonal human conversation detected",
    };
  }

  // --------------------------------------------------------------------------
  // RULE 5: UNCATEGORIZED (Fallback)
  // Ambiguous messages are marked UNCATEGORIZED for Tier-2 AI processing.
  // --------------------------------------------------------------------------
  return {
    category: "UNCATEGORIZED",
    isProtected: false,
    protectedCategory: null,
    confidence: 0.50,
    reason: "Ambiguous pattern; deferred to Tier-2 AI classification",
  };
}

// ============================================================================
// TIER-2 AI BRIDGE & SAFETY EVALUATION
// ============================================================================

/**
 * Full Two-Tier Email Classification Pipeline:
 * 1. Runs Tier-1 deterministic classifier at 0 token cost.
 * 2. If UNCATEGORIZED, invokes Tier-2 Gemini AI service.
 * 3. Enforces that Tier-1 protected flags override any AI claims.
 * 4. Runs deterministic Safety Engine to produce action decisions.
 *
 * @param {Object} params
 * @param {Object} params.email - { subject, snippet, sender, senderDomain, hasUnsubscribe, precedence }
 * @param {Array|Object} [params.policies] - User safety policies
 * @param {Object} [params.options] - Options passed to Gemini service (e.g. mockClient)
 * @returns {Promise<{
 *   classification: Object,
 *   evaluations: Array<Object>,
 *   isAiTierUsed: boolean
 * }>}
 */
export async function classifyAndTriageEmail({ email, policies = null, options = {} }) {
  const tier1 = classifyEmail(email);

  // If Tier-1 resolved to a concrete category (Protected, Receipt, Newsletter, Personal),
  // skip LLM completely (0 tokens, 0 latency)
  if (tier1.category !== "UNCATEGORIZED") {
    const suggestedActions = tier1.isProtected
      ? ["LABEL"]
      : tier1.category === "NEWSLETTER"
      ? ["LABEL", "ARCHIVE"]
      : ["LABEL"];

    const classification = {
      category: tier1.category,
      protectedCategory: tier1.protectedCategory,
      priority: tier1.isProtected ? "HIGH" : "MEDIUM",
      confidence: tier1.confidence,
      riskLevel: tier1.isProtected ? "CRITICAL" : "SAFE",
      requiresReply: tier1.category === "PERSONAL",
      suggestedActions,
      reason: tier1.reason,
      modelVersion: "deterministic-tier1",
    };

    const evaluations = evaluateProposalActions({
      email: { ...email, isProtected: tier1.isProtected, protectedCategory: tier1.protectedCategory },
      classification,
      policies,
    });

    return {
      classification,
      evaluations,
      isAiTierUsed: false,
    };
  }

  // Tier-2: Email is UNCATEGORIZED -> invoke Gemini structured output service
  const aiResult = await classifyEmailWithAI(
    {
      subject: email.subject,
      snippet: email.snippet,
      sender: email.sender,
      senderDomain: email.senderDomain,
    },
    options
  );

  // PRECEDENCE INVARIANT:
  // Even if AI claims an email is safe or promotional, Tier-1 protection signals ALWAYS WIN.
  const isProtected = tier1.isProtected || aiResult.category === "PROTECTED";
  const protectedCategory = tier1.protectedCategory || aiResult.protectedCategory || null;

  const finalClassification = {
    category: isProtected ? "PROTECTED" : aiResult.category,
    isProtected,
    protectedCategory,
    priority: aiResult.priority,
    confidence: aiResult.confidence,
    riskLevel: isProtected ? "CRITICAL" : aiResult.riskLevel,
    requiresReply: aiResult.requiresReply,
    suggestedActions: isProtected ? ["LABEL"] : aiResult.suggestedActions,
    reason: aiResult.reason,
    modelVersion: aiResult.modelVersion || "gemini-tier2",
  };

  const evaluations = evaluateProposalActions({
    email: { ...email, isProtected, protectedCategory },
    classification: finalClassification,
    policies,
  });

  return {
    classification: finalClassification,
    evaluations,
    isAiTierUsed: true,
  };
}

/**
 * Persists EmailClassification and ActionProposal records in PostgreSQL.
 *
 * @param {Object} params
 * @param {string} params.emailRecordId - ID of EmailRecord in DB
 * @param {Object} params.classification - Classification object
 * @param {Array<Object>} params.evaluations - Evaluated action decisions
 * @returns {Promise<{ classificationRecord: Object, proposals: Array<Object> }>}
 */
export async function persistEmailClassificationAndProposals({
  emailRecordId,
  classification,
  evaluations,
}) {
  return await prisma.$transaction(async (tx) => {
    // Serialise concurrent classification of the SAME email (e.g. overlapping jobs after back-to-back
    // syncs). A transaction-scoped advisory lock is released automatically on commit/rollback, so the
    // existence check below cannot race with a second writer and create duplicate proposals.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${emailRecordId}))`;

    // 1. Upsert EmailClassification
    const classificationRecord = await tx.emailClassification.upsert({
      where: { emailId: emailRecordId },
      create: {
        emailId: emailRecordId,
        category: classification.category,
        protectedCategory: classification.protectedCategory,
        priority: classification.priority,
        riskLevel: classification.riskLevel,
        confidence: classification.confidence,
        requiresReply: classification.requiresReply || false,
        reason: classification.reason,
        modelVersion: classification.modelVersion || "tier1",
      },
      update: {
        category: classification.category,
        protectedCategory: classification.protectedCategory,
        priority: classification.priority,
        riskLevel: classification.riskLevel,
        confidence: classification.confidence,
        requiresReply: classification.requiresReply || false,
        reason: classification.reason,
        modelVersion: classification.modelVersion || "tier1",
      },
    });

    // 2. Create ActionProposal records for each evaluated action. Idempotent: an action that already
    // has a proposal for this email (in any state) is never proposed again, so reruns and retries
    // cannot spam the user or resurrect a proposal they already rejected.
    const existingProposals = await tx.actionProposal.findMany({
      where: { emailId: emailRecordId },
      select: { proposedAction: true },
    });
    const alreadyProposed = new Set(existingProposals.map((p) => p.proposedAction));

    const proposals = [];
    for (const evaluation of evaluations) {
      if (alreadyProposed.has(evaluation.action)) continue;
      alreadyProposed.add(evaluation.action);

      const proposal = await tx.actionProposal.create({
        data: {
          emailId: emailRecordId,
          proposedAction: evaluation.action,
          reason: evaluation.reason,
          confidence: evaluation.confidence,
          riskLevel: evaluation.riskLevel,
          decision: evaluation.decision, // ALLOW_AUTO | REQUIRE_APPROVAL | DENY
          status: "PROPOSED",
        },
      });
      proposals.push(proposal);
    }

    return { classificationRecord, proposals };
  });
}

/**
 * Finds the account's emails that have no EmailClassification yet and enqueues them for
 * classification in small batches. Called after every successful sync (queue worker and the
 * no-queue fallback) so the sync -> classify -> recommend pipeline is actually connected.
 *
 * No deterministic job id is used on purpose: BullMQ silently ignores an add() whose id still exists
 * (completed jobs are retained for 24h), which would drop a legitimate re-enqueue. Idempotency is
 * enforced where it matters instead: the worker skips already-classified emails and
 * persistEmailClassificationAndProposals never duplicates a proposal.
 *
 * @param {string} accountId
 * @param {string|null} [userId] - Owner of the account (loads the user's safety policies in the worker)
 * @param {Object} [options]
 * @param {number} [options.batchSize=25]
 * @param {number} [options.maxEmails=250] - Upper bound per call to protect AI quota
 * @returns {Promise<{ status: string, batches: number, count: number }>}
 */
export async function enqueueClassificationForUnclassified(
  accountId,
  userId = null,
  { batchSize = 25, maxEmails = 250 } = {}
) {
  if (!accountId) return { status: "SKIPPED", batches: 0, count: 0 };

  const pending = await prisma.emailRecord.findMany({
    where: { accountId, classification: null },
    select: { id: true },
    orderBy: { receivedAt: "desc" },
    take: maxEmails,
  });

  if (pending.length === 0) return { status: "SKIPPED", batches: 0, count: 0 };

  let resolvedUserId = userId;
  if (!resolvedUserId) {
    const account = await prisma.emailAccount.findUnique({ where: { id: accountId }, select: { userId: true } });
    resolvedUserId = account?.userId ?? null;
  }

  let batches = 0;
  for (let i = 0; i < pending.length; i += batchSize) {
    const emailIds = pending.slice(i, i + batchSize).map((e) => e.id);
    const result = await enqueueClassifyJob({ emailIds, accountId, userId: resolvedUserId });
    if (result.status !== "ENQUEUED") {
      return { status: result.status, batches, count: pending.length };
    }
    batches++;
  }

  return { status: "ENQUEUED", batches, count: pending.length };
}

/**
 * Enqueues a batch of email IDs for background Tier-2 AI classification.
 *
 * @param {Object} params
 * @param {string[]} params.emailIds - List of EmailRecord IDs
 * @param {string} [params.accountId] - Target EmailAccount id
 * @param {string} [params.userId] - Authenticated User id
 * @returns {Promise<{ jobId?: string, status: string, count: number }>}
 */
export async function enqueueClassifyJob({ emailIds = [], accountId = null, userId = null }) {
  if (!Array.isArray(emailIds) || emailIds.length === 0) {
    return { status: "SKIPPED", count: 0 };
  }

  const classifyQueue = getClassifyQueue();

  if (!classifyQueue) {
    console.warn("⚠️ [ClassifierService] classifyQueue unavailable. Skipping async enqueue.");
    return { status: "UNAVAILABLE", count: emailIds.length };
  }

  const job = await classifyQueue.add(
    "classifyBatch",
    { emailIds, accountId, userId },
    {
      attempts: 3,
      backoff: { ...JITTER_BACKOFF, delay: 2000 },
    }
  );

  return {
    jobId: String(job.id),
    status: "ENQUEUED",
    count: emailIds.length,
  };
}



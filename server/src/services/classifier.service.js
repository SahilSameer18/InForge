/**
 * InForge Tier-1 Deterministic Regex & Rule Classifier Engine
 *
 * Categorizes incoming emails into deterministic categories (PROTECTED, RECEIPT,
 * NEWSLETTER, PERSONAL, UNCATEGORIZED) with zero AI quota consumption.
 *
 * PRECEDENCE INVARIANT:
 * PROTECTED (Rule 1, always wins) > RECEIPT (Rule 2) > NEWSLETTER (Rule 3) > PERSONAL (Rule 4) > UNCATEGORIZED (Rule 5)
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

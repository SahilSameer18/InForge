/**
 * InForge Reliability & Retry Strategy Engine
 *
 * Implements enterprise error classification (Transient vs Permanent) and
 * bounded exponential backoff with decorrelated random jitter to protect against
 * retry storms ("thundering herd" problem) when recovering from upstream outages.
 */

const RATE_LIMIT_REASONS = [
  "ratelimitexceeded",
  "userratelimitexceeded",
  "quotaexceeded",
  "dailylimitexceeded",
  "resource_exhausted",
];

/**
 * Detects rate-limit / quota errors regardless of HTTP status. Google APIs report many
 * rate limits as HTTP 403 (reason "rateLimitExceeded" / "userRateLimitExceeded"), which a
 * naive "403 = forbidden = permanent" rule would wrongly fail-fast instead of retrying.
 *
 * @param {Error|Object|string} error
 * @returns {boolean}
 */
export function isRateLimitError(error) {
  if (!error || typeof error !== "object") {
    return /rate ?limit|quota exceeded|too many requests/i.test(String(error || ""));
  }

  const apiError = error.response?.data?.error;
  const reasons = [
    ...(Array.isArray(apiError?.errors) ? apiError.errors : []),
    ...(Array.isArray(error.errors) ? error.errors : []),
  ].map((e) => String(e?.reason || "").toLowerCase());

  if (reasons.some((r) => RATE_LIMIT_REASONS.includes(r))) return true;
  if (String(apiError?.status || "").toLowerCase() === "resource_exhausted") return true;

  return /rate ?limit|quota exceeded|too many requests/i.test(String(error.message || ""));
}

/**
 * Classifies whether an error is transient (retryable via queue backoff).
 * Examples: Network drops, socket timeouts, HTTP 429 rate limits, HTTP 500/502/503/504.
 *
 * @param {Error|Object|string} error
 * @returns {boolean}
 */
export function isTransientError(error) {
  if (!error) return false;

  // If explicitly flagged as permanent, immediately reject
  if (isPermanentError(error)) return false;

  // If explicitly marked transient
  if (error.isTransient === true) return true;

  if (isRateLimitError(error)) return true;

  // Check HTTP status or error code
  const code = error.code || error.status || error.statusCode || error.response?.status;
  if (code) {
    const numCode = Number(code);
    if ([429, 500, 502, 503, 504].includes(numCode)) return true;
    if (
      [
        "ECONNRESET",
        "ETIMEDOUT",
        "EAI_AGAIN",
        "ECONNREFUSED",
        "ENOTFOUND",
        "EPIPE",
        "UND_ERR_CONNECT_TIMEOUT",
        "UND_ERR_SOCKET",
      ].includes(code)
    ) {
      return true;
    }
  }

  // Inspect message text
  const msg = String(error.message || error || "").toLowerCase();
  const transientPatterns = [
    "rate limit",
    "too many requests",
    "429",
    "resource has been exhausted",
    "quota exceeded",
    "high demand",
    "econnreset",
    "etimedout",
    "eai_again",
    "econnrefused",
    "socket hang up",
    "network timeout",
    "service unavailable",
    "bad gateway",
    "gateway timeout",
    "server error",
    "502",
    "503",
    "504",
  ];

  return transientPatterns.some((pattern) => msg.includes(pattern));
}

/**
 * Classifies whether an error is permanent (non-retryable / fail-fast).
 * Examples: Safety Engine DENY decision, Zod validation errors, 401/403/404,
 * database constraint violations (P2002), and business logic invariant violations.
 *
 * @param {Error|Object|string} error
 * @returns {boolean}
 */
export function isPermanentError(error) {
  if (!error) return false;

  // Explicitly marked non-retryable
  if (error.isPermanent === true || error.nonRetryable === true) return true;

  const msg = String(error.message || error || "");

  // Rule 1 & Rule 2 Safety Engine Hard Invariant Vetoes
  if (
    msg.includes("Invariant Violation") ||
    msg.includes("decision DENY") ||
    msg.includes("Safety Engine vetoed") ||
    msg.includes("cannot be approved") ||
    error.name === "SafetyDenyError" ||
    (msg.includes("SafetyEngine") && msg.includes("DENY")) ||
    (msg.includes("Safety Engine") && msg.includes("DENY"))
  ) {
    return true;
  }

  // Schema validation errors
  if (
    error.name === "ZodError" ||
    error.name === "PrismaClientValidationError" ||
    error.name === "ValidationError"
  ) {
    return true;
  }

  // Rate limits are retryable even when Google reports them as HTTP 403
  if (isRateLimitError(error)) return false;

  // Check HTTP status or database error code
  const code = error.code || error.status || error.statusCode || error.response?.status;
  if (code) {
    const numCode = Number(code);
    if ([400, 401, 403, 404, 422].includes(numCode)) return true;
    if (["P2002", "P2025"].includes(code)) return true; // Prisma unique constraint or not found
  }

  const lowerMsg = msg.toLowerCase();
  const permanentPatterns = [
    "invalid_grant",
    "unauthorized",
    "forbidden",
    "invalid credentials",
    "not allowlisted",
    "token has been expired or revoked",
    "not found",
    "schema validation",
    "argument `id` is missing",
  ];

  return permanentPatterns.some((pattern) => lowerMsg.includes(pattern));
}

/**
 * Returns error category: 'PERMANENT' | 'TRANSIENT'.
 *
 * @param {Error|Object|string} error
 * @returns {'PERMANENT' | 'TRANSIENT'}
 */
export function classifyError(error) {
  if (isPermanentError(error)) return "PERMANENT";
  if (isTransientError(error)) return "TRANSIENT";
  // Default to transient for unexpected network failures unless explicitly permanent
  return "TRANSIENT";
}

/**
 * Computes bounded exponential backoff with decorrelated random jitter.
 * Prevents the "thundering herd" problem when retrying against Google or Gemini APIs.
 *
 * Formula:
 *   exponential = min(maxDelay, baseDelay * factor^attempt)
 *   jitterMultiplier = (1 - jitterRatio) + (Math.random() * 2 * jitterRatio)
 *   delay = min(maxDelay, round(exponential * jitterMultiplier))
 *
 * @param {number} attempt - Zero-indexed or 1-indexed attempt number
 * @param {Object} [options={}]
 * @param {number} [options.baseDelay=1000] - Base delay in milliseconds
 * @param {number} [options.maxDelay=30000] - Maximum delay ceiling in milliseconds
 * @param {number} [options.factor=2] - Exponential growth factor
 * @param {number} [options.jitterRatio=0.5] - Jitter variance ratio (0.5 = 50% variance: 0.5x to 1.5x)
 * @returns {number} Delay in milliseconds
 */
export function calculateBackoffWithJitter(
  attempt,
  { baseDelay = 1000, maxDelay = 30000, factor = 2, jitterRatio = 0.5 } = {}
) {
  const safeAttempt = Math.max(0, Number(attempt) || 0);
  const exponential = Math.min(maxDelay, baseDelay * Math.pow(factor, safeAttempt));

  // Jitter multiplier ranges between (1 - jitterRatio) and (1 + jitterRatio)
  const minMultiplier = Math.max(0.1, 1 - jitterRatio);
  const multiplier = minMultiplier + Math.random() * (2 * jitterRatio);
  const computed = Math.round(exponential * multiplier);

  // Bound within [baseDelay * minMultiplier, maxDelay]
  const floor = Math.round(baseDelay * minMultiplier);
  return Math.min(maxDelay, Math.max(floor, computed));
}

/**
 * BullMQ custom backoff strategy callback (registered as `settings.backoffStrategy`).
 * If the error is classified as permanent, returns -1 to abort retry immediately.
 * Otherwise returns calculated delay with jitter. The base delay comes from the job's
 * own `backoff.delay` option (default 1000ms).
 *
 * @param {number} attemptsMade - Number of attempts made so far
 * @param {string} type - Backoff type name
 * @param {Error} err - Error that caused the job failure
 * @param {import("bullmq").Job} [job] - Failed job (supplies per-job base delay)
 * @returns {number} Delay in milliseconds, or -1 to fail immediately
 */
export function bullmqBackoffStrategy(attemptsMade, type, err, job) {
  if (isPermanentError(err)) {
    return -1; // BullMQ convention: -1 immediately moves job to FAILED state
  }

  const jobDelay = Number(job?.opts?.backoff?.delay);
  const baseDelay = Number.isFinite(jobDelay) && jobDelay > 0 ? jobDelay : 1000;

  return calculateBackoffWithJitter(Math.max(0, attemptsMade - 1), {
    baseDelay,
    maxDelay: 30000,
    factor: 2,
    jitterRatio: 0.5,
  });
}

export default {
  isRateLimitError,
  isTransientError,
  isPermanentError,
  classifyError,
  calculateBackoffWithJitter,
  bullmqBackoffStrategy,
};

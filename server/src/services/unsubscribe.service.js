import prisma from "../lib/prisma.js";
import { getAuthenticatedClient } from "./gmail.service.js";
import { getUnsubscribeQueue } from "./queue.service.js";
import { getRedisClient } from "../config/redis.js";
import { JITTER_BACKOFF } from "../config/queue.config.js";
import { safeRequest, validateOutboundUrl } from "../utils/safeHttp.js";
import { isPermanentError } from "../utils/retryStrategy.js";

const GMAIL_MESSAGES_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages";
const EXECUTABLE_MECHANISMS = ["HEADER_LINK", "MAILTO"];

const HAS_CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const ALL_CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;
const EMAIL_PATTERN =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

/**
 * Test-isolation hooks (never set in production code paths).
 * - executeRequesterOverride replaces the outbound delivery step.
 * - headerFetcherOverride replaces the live Gmail List-Unsubscribe header fetch and must resolve to
 *   `{ listUnsubscribe: string|null, listUnsubscribePost: string|null }`.
 */
let executeRequesterOverride = null;
let headerFetcherOverride = null;

export function setExecuteRequesterOverride(fn = null) {
  executeRequesterOverride = fn;
}

export function setHeaderFetcherOverride(fn = null) {
  headerFetcherOverride = fn;
}

function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function permanentError(message) {
  const error = new Error(message);
  error.isPermanent = true;
  return error;
}

/**
 * Normalizes untrusted header-derived text into a single safe line: control characters (including
 * CR/LF — the vector for email header injection) are removed, whitespace is collapsed, length bounded.
 */
function cleanText(value, fallback, maxLength) {
  const text = String(value ?? "")
    .replace(ALL_CONTROL_CHARS, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
  return text || fallback;
}

/**
 * Parses RFC 2369 List-Unsubscribe and RFC 8058 List-Unsubscribe-Post headers.
 * Values come from untrusted email, so every target is validated:
 *   - HTTP targets must be https:// and pass the static outbound URL policy (http:// is ignored).
 *   - mailto recipients must be a single well-formed address; subject/body are sanitized.
 *
 * @param {string|null} listUnsubHeader - Raw 'List-Unsubscribe' header
 * @param {string|null} [listUnsubPostHeader=null] - Raw 'List-Unsubscribe-Post' header
 * @returns {{
 *   hasUnsubscribe: boolean,
 *   isOneClick: boolean,
 *   httpUrl: string | null,
 *   mailto: { recipient: string, subject: string, body: string } | null,
 *   preferredMechanism: "HEADER_LINK" | "MAILTO" | null,
 *   availableMechanisms: Array<"HEADER_LINK" | "MAILTO">
 * }}
 */
export function parseListUnsubscribeHeader(listUnsubHeader, listUnsubPostHeader = null) {
  const empty = {
    hasUnsubscribe: false,
    isOneClick: false,
    httpUrl: null,
    mailto: null,
    preferredMechanism: null,
    availableMechanisms: [],
  };

  if (!listUnsubHeader || typeof listUnsubHeader !== "string" || listUnsubHeader.length > 8192) {
    return empty;
  }

  // RFC 2369 mandates angle brackets: <mailto:...>, <https:...>
  const angleBracketMatches = [...listUnsubHeader.matchAll(/<([^>]+)>/g)].map((m) => m[1].trim());

  const entries =
    angleBracketMatches.length > 0
      ? angleBracketMatches
      : listUnsubHeader.split(",").map((s) => s.trim().replace(/^<|>$/g, "")).filter(Boolean);

  let httpUrl = null;
  let mailto = null;

  for (const entry of entries) {
    if (HAS_CONTROL_CHARS.test(entry)) continue;
    const lower = entry.toLowerCase();

    if (lower.startsWith("mailto:")) {
      if (mailto) continue;

      const rawMailto = entry.slice(7);
      const queryIndex = rawMailto.indexOf("?");
      const recipientPart = queryIndex === -1 ? rawMailto : rawMailto.slice(0, queryIndex);
      const queryPart = queryIndex === -1 ? "" : rawMailto.slice(queryIndex + 1);

      let recipient;
      try {
        recipient = decodeURIComponent(recipientPart).trim();
      } catch {
        continue;
      }
      if (recipient.length > 254 || !EMAIL_PATTERN.test(recipient)) continue;

      let subject = "Unsubscribe";
      let body = "Unsubscribe";
      if (queryPart) {
        const searchParams = new URLSearchParams(queryPart);
        subject = cleanText(searchParams.get("subject"), "Unsubscribe", 200);
        body = cleanText(searchParams.get("body"), "Unsubscribe", 1000);
      }

      mailto = { recipient, subject, body };
    } else if (lower.startsWith("https://")) {
      if (httpUrl || entry.length > 2048) continue;
      try {
        validateOutboundUrl(entry);
        httpUrl = entry;
      } catch {
        // Internal/invalid target — ignore rather than ever dereference it.
      }
    }
  }

  const isOneClick = Boolean(
    httpUrl &&
      listUnsubPostHeader &&
      typeof listUnsubPostHeader === "string" &&
      listUnsubPostHeader.toLowerCase().includes("list-unsubscribe=one-click")
  );

  const availableMechanisms = [];
  if (httpUrl) availableMechanisms.push("HEADER_LINK");
  if (mailto) availableMechanisms.push("MAILTO");

  return {
    hasUnsubscribe: availableMechanisms.length > 0,
    isOneClick,
    httpUrl,
    mailto,
    preferredMechanism: availableMechanisms[0] || null,
    availableMechanisms,
  };
}

/**
 * Fetches the live List-Unsubscribe headers for a message (bodies are never stored or fetched).
 *
 * @param {{ id: string, accountId: string }} email
 * @returns {Promise<{ listUnsubscribe: string|null, listUnsubscribePost: string|null }>}
 */
async function fetchUnsubscribeHeaders(email) {
  if (headerFetcherOverride) {
    return headerFetcherOverride(email);
  }

  const client = await getAuthenticatedClient(email.accountId);
  const params = new URLSearchParams();
  params.set("format", "METADATA");
  params.append("metadataHeaders", "List-Unsubscribe");
  params.append("metadataHeaders", "List-Unsubscribe-Post");

  const response = await client.request({
    url: `${GMAIL_MESSAGES_URL}/${encodeURIComponent(email.id)}?${params.toString()}`,
  });

  const headers = response.data?.payload?.headers || [];
  const find = (name) => headers.find((h) => h.name?.toLowerCase() === name)?.value || null;

  return {
    listUnsubscribe: find("list-unsubscribe"),
    listUnsubscribePost: find("list-unsubscribe-post"),
  };
}

/**
 * Picks the request that best represents an email's unsubscribe state. UnsubscribeRequest has no
 * timestamp column, so state precedence (not id order, which is a random UUID) decides:
 * EXECUTED > CONFIRMED > PENDING > FAILED.
 */
function pickRepresentativeRequest(requests = []) {
  const rank = { EXECUTED: 4, CONFIRMED: 3, PENDING: 2, FAILED: 1 };
  return [...requests].sort((a, b) => (rank[b.status] || 0) - (rank[a.status] || 0))[0] || null;
}

async function loadOwnedEmail(emailId, userId, extraInclude = {}) {
  const email = await prisma.emailRecord.findUnique({
    where: { id: emailId },
    include: { account: { select: { id: true, userId: true, status: true } }, ...extraInclude },
  });

  if (!email || email.account.userId !== userId) {
    throw httpError(404, "Email not found or access denied");
  }
  return email;
}

/**
 * Retrieves unsubscription options and existing request state for a specific email.
 * The raw unsubscribe URL is never returned to the client — only its host — so a tokenised link
 * is not echoed into the UI, logs, or screenshots.
 *
 * @param {string} emailId - Gmail messageId
 * @param {string} userId - Authenticated user UUID
 */
export async function getUnsubscribeDetails(emailId, userId) {
  const email = await loadOwnedEmail(emailId, userId, { unsubscribeRequests: true });
  const existingRequest = pickRepresentativeRequest(email.unsubscribeRequests);

  let parsed = parseListUnsubscribeHeader(null);
  let unavailable = false;

  if (email.hasUnsubscribe) {
    try {
      const headers = await fetchUnsubscribeHeaders(email);
      parsed = parseListUnsubscribeHeader(headers.listUnsubscribe, headers.listUnsubscribePost);
    } catch (err) {
      unavailable = true;
      console.warn(`[UnsubscribeService] Could not fetch live headers for ${emailId}:`, err.message);
    }
  }

  return {
    emailId: email.id,
    sender: email.sender,
    senderDomain: email.senderDomain,
    subject: email.subject,
    hasUnsubscribe: email.hasUnsubscribe,
    options: {
      hasUnsubscribe: parsed.hasUnsubscribe,
      isOneClick: parsed.isOneClick,
      preferredMechanism: parsed.preferredMechanism,
      availableMechanisms: parsed.availableMechanisms,
      httpHost: parsed.httpUrl ? new URL(parsed.httpUrl).hostname : null,
      mailtoRecipient: parsed.mailto?.recipient ?? null,
      unavailable,
    },
    existingRequest,
  };
}

/**
 * Returns the current unsubscribe state for an email.
 *
 * @param {string} emailId
 * @param {string} userId
 */
export async function getUnsubscribeStatus(emailId, userId) {
  const email = await loadOwnedEmail(emailId, userId, { unsubscribeRequests: true });
  const request = pickRepresentativeRequest(email.unsubscribeRequests);
  return { emailId, hasRequest: Boolean(request), request };
}

/**
 * Validates and records a user's explicit unsubscribe confirmation, then queues its execution.
 *  - The mechanism must be one the email's live header actually offers (no false "success").
 *  - Idempotent: an already-executed email returns that request; an in-flight one is reused;
 *    concurrent double-clicks are serialised by a short Redis lock and a deterministic job id.
 *  - If the queue is down the request still runs (synchronously) instead of silently stalling.
 *
 * @param {string} emailId - Gmail messageId
 * @param {string} userId - Authenticated user UUID
 * @param {"HEADER_LINK"|"MAILTO"|null} [requestedMechanism]
 * @returns {Promise<{ request: any, jobId: string|null, alreadyExecuted?: boolean, isFallback?: boolean }>}
 */
export async function createUnsubscribeRequest(emailId, userId, requestedMechanism = null) {
  if (requestedMechanism && !EXECUTABLE_MECHANISMS.includes(requestedMechanism)) {
    throw httpError(400, `Unsupported unsubscribe mechanism. Use one of: ${EXECUTABLE_MECHANISMS.join(", ")}.`);
  }

  const email = await loadOwnedEmail(emailId, userId, { unsubscribeRequests: true });

  if (email.account.status !== "CONNECTED") {
    throw httpError(409, "The mailbox for this email is not connected.");
  }
  if (!email.hasUnsubscribe) {
    throw httpError(422, "This email does not advertise a List-Unsubscribe header.");
  }

  const redis = getRedisClient();
  const lockKey = `unsub-lock-${emailId}`;
  if (redis) {
    const acquired = await redis.set(lockKey, "1", "EX", 30, "NX");
    if (!acquired) {
      throw httpError(409, "An unsubscribe request for this email is already being created.");
    }
  }

  try {
    const existing = pickRepresentativeRequest(email.unsubscribeRequests);
    if (existing?.status === "EXECUTED") {
      return { request: existing, jobId: null, alreadyExecuted: true };
    }

    let request = existing && ["CONFIRMED", "PENDING"].includes(existing.status) ? existing : null;

    if (!request) {
      let parsed;
      try {
        const headers = await fetchUnsubscribeHeaders(email);
        parsed = parseListUnsubscribeHeader(headers.listUnsubscribe, headers.listUnsubscribePost);
      } catch (err) {
        console.warn(`[UnsubscribeService] Header verification failed for ${emailId}:`, err.message);
        throw httpError(502, "Could not verify this email's unsubscribe options with Gmail. Please try again.");
      }

      const mechanism = requestedMechanism || parsed.preferredMechanism;
      if (!mechanism || !parsed.availableMechanisms.includes(mechanism)) {
        throw httpError(
          422,
          mechanism
            ? `The sender does not offer the ${mechanism} unsubscribe mechanism for this email.`
            : "No safe automated unsubscribe option (https link or mailto) was found for this email."
        );
      }

      request = await prisma.unsubscribeRequest.create({
        data: { emailId, mechanism, status: "CONFIRMED" },
      });
    }

    const queue = getUnsubscribeQueue();

    if (!queue) {
      console.warn("⚠️ [UnsubscribeService] unsubscribeQueue unavailable. Executing synchronously.");
      await executeUnsubscription(request.id);
      const completed = await prisma.unsubscribeRequest.findUnique({ where: { id: request.id } });
      return { request: completed, jobId: null, isFallback: true };
    }

    try {
      const job = await queue.add(
        "execute-unsubscribe",
        {
          requestId: request.id,
          emailId,
          accountId: email.accountId,
          userId,
          mechanism: request.mechanism,
        },
        {
          attempts: 3,
          backoff: { ...JITTER_BACKOFF, delay: 3000 },
          jobId: `unsub-${request.id}`,
        }
      );
      return { request, jobId: String(job.id) };
    } catch (queueError) {
      await prisma.unsubscribeRequest
        .update({ where: { id: request.id }, data: { status: "FAILED" } })
        .catch(() => {});
      console.error("❌ [UnsubscribeService] Failed to enqueue unsubscribe job:", queueError.message);
      throw httpError(503, "The unsubscribe queue is temporarily unavailable. Please try again shortly.");
    }
  } finally {
    if (redis) {
      await redis.del(lockKey).catch(() => {});
    }
  }
}

/**
 * Builds the RFC 5322 message for a mailto unsubscribe. Recipient is re-validated as a single
 * address, subject is RFC 2047-encoded when non-ASCII, body is base64 — so no sender-controlled
 * value can ever introduce an extra header line (CRLF injection) or additional recipient.
 *
 * @param {{ recipient: string, subject?: string, body?: string }} mailto
 * @returns {string}
 */
export function buildUnsubscribeMime({ recipient, subject, body }) {
  const to = String(recipient || "").trim();
  if (to.length > 254 || !EMAIL_PATTERN.test(to)) {
    throw permanentError("Refusing to send: unsubscribe recipient is not a single valid email address.");
  }

  const safeSubject = cleanText(subject, "Unsubscribe", 200);
  const encodedSubject = /^[\x20-\x7e]*$/.test(safeSubject)
    ? safeSubject
    : `=?UTF-8?B?${Buffer.from(safeSubject, "utf8").toString("base64")}?=`;
  const encodedBody = Buffer.from(cleanText(body, "Unsubscribe", 1000), "utf8")
    .toString("base64")
    .replace(/(.{76})/g, "$1\r\n");

  return [
    "MIME-Version: 1.0",
    `To: ${to}`,
    `Subject: ${encodedSubject}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    encodedBody,
  ].join("\r\n");
}

async function sendHttpUnsubscribe(parsed) {
  const { status } = await safeRequest({
    url: parsed.httpUrl,
    method: parsed.isOneClick ? "POST" : "GET",
    headers: parsed.isOneClick ? { "Content-Type": "application/x-www-form-urlencoded" } : {},
    body: parsed.isOneClick ? "List-Unsubscribe=One-Click" : null,
  });

  // 2xx = accepted. 404/410 = the subscription/endpoint is already gone, which is the desired end state.
  if ((status >= 200 && status < 300) || status === 404 || status === 410) return;

  const error = new Error(`Unsubscribe endpoint responded with HTTP ${status}.`);
  error.statusCode = status;
  if (status === 429 || status >= 500) error.isTransient = true;
  else error.isPermanent = true;
  throw error;
}

async function dispatchUnsubscription(request, email) {
  const headers = await fetchUnsubscribeHeaders(email);
  const parsed = parseListUnsubscribeHeader(headers.listUnsubscribe, headers.listUnsubscribePost);

  if (request.mechanism === "HEADER_LINK") {
    if (!parsed.httpUrl) {
      throw permanentError("The email no longer offers a safe https List-Unsubscribe link.");
    }
    return sendHttpUnsubscribe(parsed);
  }

  if (request.mechanism === "MAILTO") {
    if (!parsed.mailto) {
      throw permanentError("The email no longer offers a valid mailto List-Unsubscribe target.");
    }
    const client = await getAuthenticatedClient(email.accountId);
    const raw = Buffer.from(buildUnsubscribeMime(parsed.mailto)).toString("base64url");
    await client.request({ url: `${GMAIL_MESSAGES_URL}/send`, method: "POST", data: { raw } });
    return undefined;
  }

  throw permanentError(`Unsubscribe mechanism '${request.mechanism}' cannot be executed automatically.`);
}

/**
 * Executes a confirmed unsubscription. Honest by construction: a request is only marked EXECUTED
 * after a delivery actually succeeded, otherwise it fails (permanently or for retry).
 *
 * @param {string} requestId - UnsubscribeRequest UUID
 * @param {Object} [options]
 * @param {boolean} [options.finalAttempt=true] - When false (a queue retry is still pending) a
 *   transient failure leaves the request CONFIRMED instead of FAILED.
 * @returns {Promise<{ success: boolean, requestId: string, mechanism: string, executedAt?: Date, alreadyExecuted?: boolean, skipped?: boolean }>}
 */
export async function executeUnsubscription(requestId, { finalAttempt = true } = {}) {
  const request = await prisma.unsubscribeRequest.findUnique({
    where: { id: requestId },
    include: { email: { include: { account: true } } },
  });

  if (!request) {
    throw permanentError(`UnsubscribeRequest ${requestId} not found.`);
  }

  if (request.status === "EXECUTED") {
    return {
      success: true,
      requestId,
      mechanism: request.mechanism,
      alreadyExecuted: true,
      executedAt: request.executedAt,
    };
  }

  const redis = getRedisClient();
  const lockKey = `unsub-exec-${requestId}`;
  if (redis) {
    const acquired = await redis.set(lockKey, "1", "EX", 120, "NX");
    if (!acquired) {
      return { success: true, requestId, mechanism: request.mechanism, skipped: true, reason: "IN_PROGRESS" };
    }
  }

  const { email } = request;
  const { account } = email;

  try {
    // Another request for the same email may have already completed (e.g. a retried duplicate).
    const sibling = await prisma.unsubscribeRequest.findFirst({
      where: { emailId: request.emailId, status: "EXECUTED", id: { not: requestId } },
    });
    if (sibling) {
      const executedAt = sibling.executedAt || new Date();
      await prisma.unsubscribeRequest.update({
        where: { id: requestId },
        data: { status: "EXECUTED", executedAt },
      });
      return { success: true, requestId, mechanism: request.mechanism, alreadyExecuted: true, executedAt };
    }

    if (account.status === "DISCONNECTED") {
      throw permanentError(`Account ${account.id} is DISCONNECTED. Cannot send unsubscribe request.`);
    }

    if (executeRequesterOverride) {
      await executeRequesterOverride({ request, email, account });
    } else {
      await dispatchUnsubscription(request, email);
    }

    const executedAt = new Date();

    // State change and its immutable audit entry commit together or not at all.
    await prisma.$transaction([
      prisma.unsubscribeRequest.update({
        where: { id: requestId },
        data: { status: "EXECUTED", executedAt },
      }),
      prisma.auditLog.create({
        data: {
          userId: account.userId,
          actionType: "UNSUBSCRIBE",
          targetEmailIds: [email.id],
          previousState: {
            status: "CONFIRMED",
            mechanism: request.mechanism,
            sender: email.sender,
            subject: email.subject,
          },
        },
      }),
    ]);

    console.log(`✅ [Unsubscribe] Executed unsubscription for request ${requestId} (${email.sender})`);

    return { success: true, requestId, mechanism: request.mechanism, executedAt };
  } catch (error) {
    console.error(`❌ [Unsubscribe] Failed to execute unsubscription ${requestId}:`, error.message);

    if (finalAttempt || isPermanentError(error)) {
      await prisma.unsubscribeRequest
        .update({ where: { id: requestId }, data: { status: "FAILED" } })
        .catch(() => {});
    }

    throw error;
  } finally {
    if (redis) {
      await redis.del(lockKey).catch(() => {});
    }
  }
}

export default {
  parseListUnsubscribeHeader,
  buildUnsubscribeMime,
  getUnsubscribeDetails,
  getUnsubscribeStatus,
  createUnsubscribeRequest,
  executeUnsubscription,
  setExecuteRequesterOverride,
  setHeaderFetcherOverride,
};

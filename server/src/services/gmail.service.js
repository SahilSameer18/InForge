import prisma from "../lib/prisma.js";
import { encrypt, decrypt } from "./crypto.service.js";
import { getOAuth2Client } from "./googleOAuth.service.js";
import { isPermanentError, isRateLimitError } from "../utils/retryStrategy.js";
import { decodeHtmlEntities } from "../utils/text.js";

/**
 * Labels that mean a message is not inbound mail InForge should triage.
 * - DRAFT: the user's own unsent drafts (including drafts InForge itself saved)
 * - SPAM / TRASH: the user already discarded it
 * - SENT: mail the user wrote — kept only when it also sits in the INBOX (e.g. a message sent to self)
 */
const NON_INGESTIBLE_LABELS = ["DRAFT", "SPAM", "TRASH"];

/**
 * Decides whether a Gmail message belongs in InForge's mailbox view.
 *
 * @param {string[]|null|undefined} labelIds - Full Gmail label set of the message
 * @returns {boolean}
 */
export function shouldIngestMessage(labelIds) {
  const labels = Array.isArray(labelIds) ? labelIds : [];
  if (labels.some((label) => NON_INGESTIBLE_LABELS.includes(label))) return false;
  if (labels.includes("SENT") && !labels.includes("INBOX")) return false;
  return true;
}

const GMAIL_BASE_URL = "https://gmail.googleapis.com/gmail/v1/users/me";

/**
 * Decodes RFC 2047 MIME encoded-word headers (e.g. "=?UTF-8?B?..." or "=?ISO-8859-1?Q?...").
 * Handles Base64 ('B') and Quoted-Printable ('Q') encodings.
 *
 * @param {string} encodedStr - Raw header value
 * @returns {string} Decoded UTF-8 string
 */
export function decodeMimeWord(encodedStr) {
  if (!encodedStr || typeof encodedStr !== "string") {
    return encodedStr || "";
  }

  // Check if string contains MIME encoded-word pattern: =?charset?encoding?text?=
  const mimeWordRegex = /=\?([^?]+)\?([BbQq])\?([^?]+)\?=/g;
  if (!mimeWordRegex.test(encodedStr)) {
    return encodedStr;
  }

  // Replace all encoded words in the string
  return encodedStr.replace(/=\?([^?]+)\?([BbQq])\?([^?]+)\?=/g, (match, charset, encoding, text) => {
    try {
      const enc = encoding.toUpperCase();
      const targetCharset = charset.toLowerCase();

      if (enc === "B") {
        // Base64 decoding
        const buf = Buffer.from(text, "base64");
        return targetCharset === "utf-8" || targetCharset === "utf8"
          ? buf.toString("utf8")
          : buf.toString("latin1");
      } else if (enc === "Q") {
        // Quoted-Printable decoding
        const unescaped = text
          .replace(/_/g, " ")
          .replace(/=([0-9A-Fa-f]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
        const buf = Buffer.from(unescaped, "binary");
        return targetCharset === "utf-8" || targetCharset === "utf8"
          ? buf.toString("utf8")
          : buf.toString("latin1");
      }
    } catch {
      return match;
    }
    return match;
  });
}

/**
 * Extracts normalized sender name, email, and domain from a From header.
 * E.g. "Stripe Support <support@stripe.com>" -> { sender: "...", senderDomain: "stripe.com" }
 *
 * @param {string} fromHeader
 * @returns {{ sender: string, senderDomain: string }}
 */
export function parseSenderDetails(fromHeader) {
  if (!fromHeader || typeof fromHeader !== "string") {
    return { sender: "unknown", senderDomain: "unknown" };
  }

  const decoded = decodeMimeWord(fromHeader).trim();

  // Match email inside angle brackets: Name <email@domain.com>
  const angleMatch = decoded.match(/<([^>]+)>/);
  let email = angleMatch ? angleMatch[1].trim() : decoded;

  // Fallback: extract any email pattern if bracket matching was ambiguous
  if (!email.includes("@")) {
    const emailMatch = decoded.match(/[\w.-]+@[\w.-]+\.[a-zA-Z]{2,}/);
    if (emailMatch) {
      email = emailMatch[0];
    }
  }

  let senderDomain = "unknown";
  if (email && email.includes("@")) {
    const parts = email.split("@");
    senderDomain = parts[parts.length - 1].toLowerCase().replace(/[>)\s]/g, "");
  }

  return {
    sender: decoded || email || "unknown",
    senderDomain: senderDomain || "unknown",
  };
}

/**
 * Inspects and handles Gmail API errors.
 * Marks EmailAccount as DISCONNECTED on 'invalid_grant' to prevent infinite retries.
 *
 * @param {any} error - Thrown error object from googleapis / fetch
 * @param {string} [accountId] - Database EmailAccount ID
 * @returns {Promise<{ isRevoked: boolean, isRateLimited: boolean, retryAfterMs: number | null }>}
 */
export async function handleGmailApiError(error, accountId) {
  const errorMessage = String(error?.message || "");
  const errorCode = error?.code || error?.status || error?.response?.status;
  const errorData = error?.response?.data?.error;

  // 1. Detect revoked tokens / invalid_grant
  const isRevoked =
    errorMessage.includes("invalid_grant") ||
    (typeof errorData === "string" && errorData.includes("invalid_grant")) ||
    errorData?.message?.includes("invalid_grant") ||
    errorData?.status === "UNAUTHENTICATED";

  if (isRevoked && accountId) {
    try {
      await prisma.emailAccount.update({
        where: { id: accountId },
        data: { status: "DISCONNECTED" },
      });
      console.warn(`[Gmail Service] Account ${accountId} marked DISCONNECTED due to invalid_grant`);
    } catch (dbErr) {
      console.error(`[Gmail Service] Failed to mark account ${accountId} as DISCONNECTED:`, dbErr);
    }
  }

  // 2. Detect rate limit / transient 429 or 503
  const isRateLimited = errorCode === 429 || errorCode === 503 || isRateLimitError(error);
  let retryAfterMs = null;

  const retryHeader = error?.response?.headers?.["retry-after"];
  if (retryHeader) {
    const parsedSec = parseInt(retryHeader, 10);
    if (!isNaN(parsedSec) && parsedSec > 0) {
      retryAfterMs = parsedSec * 1000;
    }
  }

  return {
    isRevoked,
    isRateLimited,
    retryAfterMs,
  };
}

/**
 * Executes an async operation with bounded exponential backoff and jitter.
 * Fails fast without retrying if account access has been revoked.
 *
 * @template T
 * @param {() => Promise<T>} fn
 * @param {{ maxRetries?: number, initialDelayMs?: number, accountId?: string }} [options]
 * @returns {Promise<T>}
 */
export async function executeWithRetry(fn, options = {}) {
  const { maxRetries = 3, initialDelayMs = 400, accountId = null } = options;

  let attempt = 0;

  while (attempt <= maxRetries) {
    try {
      return await fn();
    } catch (error) {
      const { isRevoked, isRateLimited, retryAfterMs } = await handleGmailApiError(error, accountId);

      // Never retry if access token/refresh token has been permanently revoked, or when the failure is
      // permanent (400/401/404/422 ...): retrying cannot succeed and only burns quota and latency.
      // Rate limits (including Google's HTTP 403 rateLimitExceeded) stay retryable.
      if (isRevoked || isPermanentError(error)) {
        throw error;
      }

      attempt++;
      if (attempt > maxRetries) {
        throw error;
      }

      // Calculate backoff delay with jitter
      const exponentialDelay = initialDelayMs * Math.pow(2, attempt - 1);
      const jitter = Math.floor(Math.random() * 100);
      const delayMs = retryAfterMs || (exponentialDelay + jitter);

      console.warn(
        `[Gmail Service] Transient error (${error?.message || "unknown"}). Retrying attempt ${attempt}/${maxRetries} in ${delayMs}ms...`
      );

      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  throw new Error("executeWithRetry: Exceeded maximum retry attempts.");
}

let clientOverride = null;

/**
 * Sets an optional mock OAuth2Client override for testing environments.
 * Pass null to restore standard production behavior.
 *
 * @param {any} [override]
 */
export function setClientOverride(override = null) {
  clientOverride = override;
}

/**
 * Retrieves an authorized OAuth2Client for an EmailAccount with transparent token auto-renewal.
 * Registers a 'tokens' event listener to automatically re-encrypt and persist refreshed tokens.
 *
 * @param {string} accountId - EmailAccount UUID
 * @returns {Promise<import("google-auth-library").OAuth2Client>}
 */
export async function getAuthenticatedClient(accountId) {
  if (clientOverride) {
    return clientOverride;
  }

  if (!accountId || typeof accountId !== "string") {
    throw new Error("getAuthenticatedClient: Valid accountId is required.");
  }

  const account = await prisma.emailAccount.findUnique({
    where: { id: accountId },
  });

  if (!account) {
    throw new Error(`EmailAccount ${accountId} not found in database.`);
  }

  if (account.status === "DISCONNECTED") {
    throw new Error(`EmailAccount ${accountId} is DISCONNECTED. User must reconnect account.`);
  }

  // Decrypt stored AES-256-GCM tokens from Neon DB
  const accessToken = decrypt(account.accessToken);
  const refreshToken = decrypt(account.refreshToken);

  const client = getOAuth2Client();

  client.setCredentials({
    access_token: accessToken,
    refresh_token: refreshToken,
  });

  // Attach silent token refresh handler
  // Google's OAuth2Client fires 'tokens' whenever it auto-refreshes an expired access_token
  client.on("tokens", async (newTokens) => {
    try {
      const updateData = {};
      if (newTokens.access_token) {
        updateData.accessToken = encrypt(newTokens.access_token);
      }
      if (newTokens.refresh_token) {
        updateData.refreshToken = encrypt(newTokens.refresh_token);
      }

      if (Object.keys(updateData).length > 0) {
        await prisma.emailAccount.update({
          where: { id: accountId },
          data: updateData,
        });
        console.log(`[Gmail Service] Silently refreshed and persisted access token for account ${accountId}`);
      }
    } catch (err) {
      console.error(`[Gmail Service] Failed to persist silently refreshed tokens for account ${accountId}:`, err);
    }
  });

  return client;
}

/**
 * Helper to extract header value from Gmail headers array.
 *
 * @param {Array<{ name: string, value: string }>} headers
 * @param {string} headerName
 * @returns {string | null}
 */
function findHeader(headers, headerName) {
  if (!Array.isArray(headers)) return null;
  const target = headerName.toLowerCase();
  const found = headers.find((h) => h.name && h.name.toLowerCase() === target);
  return found ? found.value : null;
}

/**
 * Fetches message metadata for a batch of message IDs.
 * Uses format=METADATA and selective header retrieval to minimize quota and network payload.
 *
 * @param {import("google-auth-library").OAuth2Client} client
 * @param {string[]} messageIds - Array of Gmail message IDs
 * @param {string} [accountId] - EmailAccount ID for error handling context
 * @param {number} [concurrency=10] - Number of parallel message requests
 * @returns {Promise<Array<{
 *   id: string,
 *   threadId: string,
 *   snippet: string,
 *   historyId: string | null,
 *   labels: string[],
 *   receivedAt: Date,
 *   subject: string,
 *   sender: string,
 *   senderDomain: string,
 *   hasUnsubscribe: boolean,
 *   listUnsubscribe: string | null
 * }>>}
 */
export async function fetchMessageBatch(client, messageIds, accountId = null, concurrency = 10) {
  if (!Array.isArray(messageIds) || messageIds.length === 0) {
    return [];
  }

  const results = [];

  // Process in chunks of bounded concurrency to protect API quota
  for (let i = 0; i < messageIds.length; i += concurrency) {
    const chunk = messageIds.slice(i, i + concurrency);

    const chunkPromises = chunk.map((id) =>
      executeWithRetry(async () => {
        const metadataParams = [
          "format=METADATA",
          "metadataHeaders=Subject",
          "metadataHeaders=From",
          "metadataHeaders=To",
          "metadataHeaders=Date",
          "metadataHeaders=List-Unsubscribe",
          "metadataHeaders=Precedence",
        ].join("&");

        const response = await client.request({
          url: `${GMAIL_BASE_URL}/messages/${id}?${metadataParams}`,
        });

        const data = response.data;
        const headers = data.payload?.headers || [];

        const rawSubject = findHeader(headers, "Subject") || "(no subject)";
        const rawFrom = findHeader(headers, "From") || "unknown";
        const rawListUnsubscribe = findHeader(headers, "List-Unsubscribe");
        const rawPrecedence = findHeader(headers, "Precedence");

        const decodedSubject = decodeHtmlEntities(decodeMimeWord(rawSubject));
        const { sender, senderDomain } = parseSenderDetails(rawFrom);

        const internalDateMs = data.internalDate ? parseInt(data.internalDate, 10) : Date.now();

        return {
          id: data.id,
          threadId: data.threadId || data.id,
          snippet: decodeHtmlEntities(data.snippet || ""),
          historyId: data.historyId || null,
          labels: Array.isArray(data.labelIds) ? data.labelIds : [],
          receivedAt: new Date(internalDateMs),
          subject: decodedSubject,
          sender,
          senderDomain,
          hasUnsubscribe: Boolean(rawListUnsubscribe),
          listUnsubscribe: rawListUnsubscribe,
          precedence: rawPrecedence ? rawPrecedence.toLowerCase() : null,
        };
      }, { accountId })
    );

    const settled = await Promise.allSettled(chunkPromises);

    for (const result of settled) {
      if (result.status === "fulfilled") {
        results.push(result.value);
      } else {
        console.error("[Gmail Service] Failed to fetch metadata for message:", result.reason?.message);
      }
    }
  }

  return results;
}

/**
 * Lists message IDs from mailbox with optional pagination and query.
 *
 * @param {import("google-auth-library").OAuth2Client} client
 * @param {{ maxResults?: number, pageToken?: string | null, q?: string | null, accountId?: string }} [options]
 * @returns {Promise<{ messages: Array<{ id: string, threadId: string }>, nextPageToken: string | null, resultSizeEstimate: number }>}
 */
export async function listMessages(client, options = {}) {
  const { maxResults = 100, pageToken = null, q = null, accountId = null } = options;

  return executeWithRetry(async () => {
    const queryParams = new URLSearchParams();
    queryParams.set("maxResults", String(maxResults));
    if (pageToken) queryParams.set("pageToken", pageToken);
    if (q) queryParams.set("q", q);

    const response = await client.request({
      url: `${GMAIL_BASE_URL}/messages?${queryParams.toString()}`,
    });

    const data = response.data;

    return {
      messages: Array.isArray(data.messages) ? data.messages : [],
      nextPageToken: data.nextPageToken || null,
      resultSizeEstimate: data.resultSizeEstimate || 0,
    };
  }, { accountId });
}

/**
 * Lists history records for delta sync cursor tracking.
 *
 * @param {import("google-auth-library").OAuth2Client} client
 * @param {{ startHistoryId: string, maxResults?: number, pageToken?: string | null, accountId?: string }} options
 * @returns {Promise<{ history: any[], historyId: string | null, nextPageToken: string | null }>}
 */
export async function listHistory(client, options) {
  const { startHistoryId, maxResults = 100, pageToken = null, accountId = null } = options;

  if (!startHistoryId) {
    throw new Error("listHistory: startHistoryId is required for incremental sync.");
  }

  return executeWithRetry(async () => {
    const queryParams = new URLSearchParams();
    queryParams.set("startHistoryId", String(startHistoryId));
    queryParams.set("maxResults", String(maxResults));
    if (pageToken) queryParams.set("pageToken", pageToken);

    const response = await client.request({
      url: `${GMAIL_BASE_URL}/history?${queryParams.toString()}`,
    });

    const data = response.data;

    return {
      history: Array.isArray(data.history) ? data.history : [],
      historyId: data.historyId || null,
      nextPageToken: data.nextPageToken || null,
    };
  }, { accountId });
}

/**
 * Recursively traverses Gmail message payload MIME parts to extract the HTML or plain text body.
 * Prefers HTML over plain text when available.
 *
 * @param {any} payload - Gmail message payload object
 * @returns {{ body: string, format: "html" | "text" }}
 */
export function extractBodyFromPayload(payload) {
  if (!payload) {
    return { body: "", format: "text" };
  }

  let htmlBody = "";
  let textBody = "";

  function decodeBase64Url(data) {
    if (!data) return "";
    try {
      const buff = Buffer.from(data, "base64url");
      return buff.toString("utf-8");
    } catch {
      return "";
    }
  }

  function traverse(part) {
    if (!part) return;

    const mimeType = String(part.mimeType || "").toLowerCase();
    const data = part.body?.data;

    if (data) {
      if (mimeType === "text/html" && !htmlBody) {
        htmlBody = decodeBase64Url(data);
      } else if (mimeType === "text/plain" && !textBody) {
        textBody = decodeBase64Url(data);
      }
    }

    if (Array.isArray(part.parts)) {
      for (const child of part.parts) {
        traverse(child);
      }
    }
  }

  // Handle single-part messages where payload.body.data contains content directly
  if (payload.body?.data) {
    const rootMime = String(payload.mimeType || "").toLowerCase();
    if (rootMime === "text/html") {
      htmlBody = decodeBase64Url(payload.body.data);
    } else {
      textBody = decodeBase64Url(payload.body.data);
    }
  }

  // Traverse nested multipart hierarchy
  traverse(payload);

  if (htmlBody) {
    return { body: htmlBody, format: "html" };
  }

  if (textBody) {
    return { body: textBody, format: "text" };
  }

  return { body: "", format: "text" };
}

/**
 * Fetches full message payload on-demand from Gmail in memory.
 * Zero database persistence is performed.
 *
 * @param {import("google-auth-library").OAuth2Client} client
 * @param {string} messageId - Gmail message ID
 * @param {string} [accountId] - EmailAccount ID for logging/error context
 * @returns {Promise<{ id: string, body: string, format: "html" | "text" }>}
 */
export async function fetchMessageBody(client, messageId, accountId = null) {
  return executeWithRetry(async () => {
    const response = await client.request({
      url: `${GMAIL_BASE_URL}/messages/${messageId}?format=FULL`,
    });

    const data = response.data;
    const { body, format } = extractBodyFromPayload(data.payload);

    return {
      id: messageId,
      body,
      format,
    };
  }, { accountId });
}

/**
 * Applies a label mutation to a single Gmail message (add and/or remove labels).
 * Used for archive (remove INBOX), mark-read (remove UNREAD), and category labeling.
 * Requires the gmail.modify OAuth scope.
 *
 * @param {import("google-auth-library").OAuth2Client} client
 * @param {string} messageId
 * @param {{ addLabelIds?: string[], removeLabelIds?: string[] }} labelChanges
 * @param {string} [accountId]
 * @returns {Promise<{ id: string, labelIds: string[] }>}
 */
export async function modifyMessageLabels(client, messageId, labelChanges = {}, accountId = null) {
  const { addLabelIds = [], removeLabelIds = [] } = labelChanges;

  if (addLabelIds.length === 0 && removeLabelIds.length === 0) {
    throw new Error("modifyMessageLabels: at least one of addLabelIds/removeLabelIds is required.");
  }

  return executeWithRetry(async () => {
    const response = await client.request({
      url: `${GMAIL_BASE_URL}/messages/${messageId}/modify`,
      method: "POST",
      data: { addLabelIds, removeLabelIds },
    });

    return {
      id: response.data.id,
      labelIds: Array.isArray(response.data.labelIds) ? response.data.labelIds : [],
    };
  }, { accountId });
}

/**
 * Lists all Gmail labels for the mailbox (system + user-created).
 *
 * @param {import("google-auth-library").OAuth2Client} client
 * @param {string} [accountId]
 * @returns {Promise<Array<{ id: string, name: string, type: string }>>}
 */
export async function listLabels(client, accountId = null) {
  return executeWithRetry(async () => {
    const response = await client.request({
      url: `${GMAIL_BASE_URL}/labels`,
    });
    return Array.isArray(response.data.labels) ? response.data.labels : [];
  }, { accountId });
}

/**
 * Creates a new user Gmail label.
 *
 * @param {import("google-auth-library").OAuth2Client} client
 * @param {string} name
 * @param {string} [accountId]
 * @returns {Promise<{ id: string, name: string }>}
 */
export async function createLabel(client, name, accountId = null) {
  return executeWithRetry(async () => {
    const response = await client.request({
      url: `${GMAIL_BASE_URL}/labels`,
      method: "POST",
      data: { name, labelListVisibility: "labelShow", messageListVisibility: "show" },
    });
    return { id: response.data.id, name: response.data.name };
  }, { accountId });
}

/**
 * Resolves a Gmail label ID by name, creating it if it doesn't exist yet.
 * Used to apply InForge's own category labels (e.g. "InForge/Receipt").
 *
 * @param {import("google-auth-library").OAuth2Client} client
 * @param {string} name
 * @param {string} [accountId]
 * @returns {Promise<string>} labelId
 */
export async function getOrCreateLabel(client, name, accountId = null) {
  const existing = await listLabels(client, accountId);
  const found = existing.find((l) => l.name === name);
  if (found) return found.id;

  try {
    const created = await createLabel(client, name, accountId);
    return created.id;
  } catch (err) {
    // Check-then-act race resilience: if another process created the label concurrently,
    // re-query label list and return the existing ID rather than failing.
    const isConflict =
      err.status === 409 ||
      err.code === 409 ||
      err.response?.status === 409 ||
      (typeof err.message === "string" && /exists|conflict/i.test(err.message));

    if (isConflict) {
      const refreshed = await listLabels(client, accountId);
      const matched = refreshed.find((l) => l.name === name);
      if (matched) return matched.id;
    }
    throw err;
  }
}

/**
 * Fetches thread metadata (messages array with headers) to inspect thread state.
 * Uses format=METADATA and selective header retrieval to strictly avoid fetching message bodies.
 *
 * @param {import("google-auth-library").OAuth2Client} client
 * @param {string} threadId - Gmail thread ID
 * @param {string} [accountId]
 * @returns {Promise<{ id: string, historyId: string, messages: Array<{ id: string, from: string, labelIds: string[], replyTo: string | null, references: string | null, date: Date, messageIdHeader: string | null, subject: string }> }>}
 */
export async function fetchThreadMetadata(client, threadId, accountId = null) {
  return executeWithRetry(async () => {
    const headerParams = ["From", "Date", "Message-ID", "Subject", "Reply-To", "References"]
      .map((name) => `metadataHeaders=${name}`)
      .join("&");
    const response = await client.request({
      url: `${GMAIL_BASE_URL}/threads/${encodeURIComponent(threadId)}?format=METADATA&${headerParams}`,
    });

    const data = response.data;
    const rawMessages = Array.isArray(data.messages) ? data.messages : [];

    const messages = rawMessages.map((m) => {
      const headers = m.payload?.headers || [];
      const fromHeader = findHeader(headers, "From") || "";
      const dateHeader = findHeader(headers, "Date") || "";
      const msgIdHeader = findHeader(headers, "Message-ID") || null;
      const subjectHeader = findHeader(headers, "Subject") || "";

      return {
        id: m.id,
        labelIds: Array.isArray(m.labelIds) ? m.labelIds : [],
        replyTo: findHeader(headers, "Reply-To") || null,
        references: findHeader(headers, "References") || null,
        from: fromHeader,
        senderDetails: parseSenderDetails(fromHeader),
        date: dateHeader ? new Date(dateHeader) : new Date(Number(m.internalDate) || Date.now()),
        messageIdHeader: msgIdHeader,
        subject: subjectHeader,
      };
    });

    return {
      id: data.id,
      historyId: data.historyId || null,
      messages,
    };
  }, { accountId });
}

/**
 * Creates a Gmail draft message in the user's mailbox via Gmail API users.drafts.create.
 *
 * CRITICAL RULE 7 INVARIANT:
 * This method creates a DRAFT only. It NEVER invokes users.messages.send or users.drafts.send.
 * The human user must review the draft and dispatch it manually from Gmail.
 *
 * @param {import("google-auth-library").OAuth2Client} client
 * @param {Object} draftPayload
 * @param {string} draftPayload.threadId - Gmail thread ID
 * @param {string} draftPayload.rawMime - URL-safe base64 encoded RFC 5322 MIME string
 * @param {string} [accountId]
 * @returns {Promise<{ id: string, message: { id: string, threadId: string } }>}
 */
export async function createGmailDraft(client, { threadId, rawMime }, accountId = null) {
  if (!rawMime || typeof rawMime !== "string") {
    throw new Error("createGmailDraft: rawMime is required and must be a base64url encoded string.");
  }

  return executeWithRetry(async () => {
    const response = await client.request({
      url: `${GMAIL_BASE_URL}/drafts`,
      method: "POST",
      data: {
        message: {
          threadId: threadId || undefined,
          raw: rawMime,
        },
      },
    });

    return {
      id: response.data.id,
      message: response.data.message || {},
    };
  }, { accountId });
}

/**
 * Replaces the content of an existing Gmail draft via users.drafts.update.
 *
 * CRITICAL RULE 7 INVARIANT: this edits a DRAFT only. It never sends anything.
 *
 * @param {import("google-auth-library").OAuth2Client} client
 * @param {Object} draftPayload
 * @param {string} draftPayload.draftId - Existing Gmail draft id
 * @param {string} [draftPayload.threadId]
 * @param {string} draftPayload.rawMime - URL-safe base64 encoded RFC 5322 MIME string
 * @param {string} [accountId]
 * @returns {Promise<{ id: string, message: { id: string, threadId: string } }>}
 */
export async function updateGmailDraft(client, { draftId, threadId, rawMime }, accountId = null) {
  if (!draftId || !rawMime || typeof rawMime !== "string") {
    throw new Error("updateGmailDraft: draftId and a base64url rawMime are required.");
  }

  return executeWithRetry(async () => {
    const response = await client.request({
      url: `${GMAIL_BASE_URL}/drafts/${encodeURIComponent(draftId)}`,
      method: "PUT",
      data: {
        id: draftId,
        message: {
          threadId: threadId || undefined,
          raw: rawMime,
        },
      },
    });

    return {
      id: response.data.id || draftId,
      message: response.data.message || {},
    };
  }, { accountId });
}

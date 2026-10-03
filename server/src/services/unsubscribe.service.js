import prisma from "../lib/prisma.js";
import { getAuthenticatedClient } from "./gmail.service.js";
import { getUnsubscribeQueue } from "./queue.service.js";

/**
 * Execution requester override hook for unit/integration testing.
 * @type {Function|null}
 */
let executeRequesterOverride = null;

export function setExecuteRequesterOverride(fn = null) {
  executeRequesterOverride = fn;
}

/**
 * Parses RFC 2369 List-Unsubscribe and RFC 8058 List-Unsubscribe-Post headers.
 * Extracts mailto and HTTP/HTTPS unsubscribe targets.
 *
 * @param {string|null} listUnsubHeader - Raw 'List-Unsubscribe' header
 * @param {string|null} [listUnsubPostHeader=null] - Raw 'List-Unsubscribe-Post' header
 * @returns {{
 *   hasUnsubscribe: boolean,
 *   isOneClick: boolean,
 *   httpUrl: string | null,
 *   mailto: { recipient: string, subject: string, body: string } | null,
 *   preferredMechanism: "HEADER_LINK" | "MAILTO" | null
 * }}
 */
export function parseListUnsubscribeHeader(listUnsubHeader, listUnsubPostHeader = null) {
  if (!listUnsubHeader || typeof listUnsubHeader !== "string") {
    return {
      hasUnsubscribe: false,
      isOneClick: false,
      httpUrl: null,
      mailto: null,
      preferredMechanism: null,
    };
  }

  // RFC 2369 mandates angle brackets: <mailto:...>, <https:...>
  const angleBracketMatches = [...listUnsubHeader.matchAll(/<([^>]+)>/g)].map((m) => m[1].trim());

  const entries = angleBracketMatches.length > 0
    ? angleBracketMatches
    : listUnsubHeader.split(",").map((s) => s.trim().replace(/^<|>$/g, "")).filter(Boolean);

  let httpUrl = null;
  let mailto = null;

  for (const entry of entries) {
    const lower = entry.toLowerCase();
    if (lower.startsWith("mailto:")) {
      const rawMailto = entry.substring(7);
      const [recipientPart, queryPart] = rawMailto.split("?");
      const recipient = decodeURIComponent(recipientPart || "").trim();
      let subject = "Unsubscribe";
      let body = "Unsubscribe";

      if (queryPart) {
        try {
          const searchParams = new URLSearchParams(queryPart);
          if (searchParams.has("subject")) subject = searchParams.get("subject") || "Unsubscribe";
          if (searchParams.has("body")) body = searchParams.get("body") || "Unsubscribe";
        } catch {
          // Keep defaults if query is malformed
        }
      }

      if (recipient && recipient.includes("@")) {
        mailto = { recipient, subject, body };
      }
    } else if (lower.startsWith("https://") || lower.startsWith("http://")) {
      // Prefer HTTPS over HTTP
      if (!httpUrl || lower.startsWith("https://")) {
        httpUrl = entry;
      }
    }
  }

  const isOneClick = Boolean(
    httpUrl &&
    httpUrl.toLowerCase().startsWith("https://") &&
    listUnsubPostHeader &&
    typeof listUnsubPostHeader === "string" &&
    listUnsubPostHeader.toLowerCase().includes("list-unsubscribe=one-click")
  );

  let preferredMechanism = null;
  if (isOneClick || httpUrl) {
    preferredMechanism = "HEADER_LINK";
  } else if (mailto) {
    preferredMechanism = "MAILTO";
  }

  return {
    hasUnsubscribe: Boolean(httpUrl || mailto),
    isOneClick,
    httpUrl,
    mailto,
    preferredMechanism,
  };
}

/**
 * Retrieves unsubscription options and existing request status for a specific email.
 *
 * @param {string} emailId - Gmail messageId
 * @param {string} userId - Authenticated user UUID
 * @returns {Promise<{
 *   emailId: string,
 *   sender: string,
 *   subject: string,
 *   hasUnsubscribe: boolean,
 *   options: any,
 *   existingRequest: any | null
 * }>}
 */
export async function getUnsubscribeDetails(emailId, userId) {
  const email = await prisma.emailRecord.findUnique({
    where: { id: emailId },
    include: {
      account: { select: { id: true, userId: true, user: { select: { email: true } } } },
      unsubscribeRequests: { orderBy: { id: "desc" }, take: 1 },
    },
  });

  if (!email || email.account.userId !== userId) {
    const error = new Error("Email not found or access denied");
    error.statusCode = 404;
    throw error;
  }

  const existingRequest = email.unsubscribeRequests?.[0] || null;

  // Fetch live headers if email hasUnsubscribe is marked true
  let parsedHeaders = {
    hasUnsubscribe: false,
    isOneClick: false,
    httpUrl: null,
    mailto: null,
    preferredMechanism: null,
  };

  if (email.hasUnsubscribe) {
    try {
      const client = await getAuthenticatedClient(email.accountId);
      const metadataParams = [
        "format=METADATA",
        "metadataHeaders=List-Unsubscribe",
        "metadataHeaders=List-Unsubscribe-Post",
      ].join("&");

      const response = await client.request({
        url: `https://gmail.googleapis.com/gmail/v1/users/me/messages/${emailId}?${metadataParams}`,
      });

      const headers = response.data?.payload?.headers || [];
      const listUnsub = headers.find((h) => h.name.toLowerCase() === "list-unsubscribe")?.value || null;
      const listUnsubPost = headers.find((h) => h.name.toLowerCase() === "list-unsubscribe-post")?.value || null;

      parsedHeaders = parseListUnsubscribeHeader(listUnsub, listUnsubPost);
    } catch (err) {
      console.warn(`[UnsubscribeService] Could not fetch live headers for ${emailId}:`, err.message);
      parsedHeaders = {
        hasUnsubscribe: true,
        isOneClick: false,
        httpUrl: null,
        mailto: null,
        preferredMechanism: "HEADER_LINK",
      };
    }
  }

  return {
    emailId: email.id,
    sender: email.sender,
    senderDomain: email.senderDomain,
    subject: email.subject,
    hasUnsubscribe: email.hasUnsubscribe || parsedHeaders.hasUnsubscribe,
    options: parsedHeaders,
    existingRequest,
  };
}

/**
 * Creates or updates an UnsubscribeRequest and queues it for asynchronous execution.
 *
 * @param {string} emailId - Gmail messageId
 * @param {string} userId - Authenticated user UUID
 * @param {"HEADER_LINK"|"MAILTO"|"FORM"} [preferredMechanism]
 * @returns {Promise<{ request: any, jobId: string }>}
 */
export async function createUnsubscribeRequest(emailId, userId, preferredMechanism = null) {
  const email = await prisma.emailRecord.findUnique({
    where: { id: emailId },
    include: { account: true },
  });

  if (!email || email.account.userId !== userId) {
    const error = new Error("Email not found or access denied");
    error.statusCode = 404;
    throw error;
  }

  const mechanism = preferredMechanism || (email.hasUnsubscribe ? "HEADER_LINK" : "FORM");

  // Create or update UnsubscribeRequest in Neon DB
  const request = await prisma.unsubscribeRequest.create({
    data: {
      emailId,
      mechanism,
      status: "CONFIRMED",
    },
  });

  // Enqueue job into BullMQ unsubscribeQueue
  const queue = getUnsubscribeQueue();
  let jobId = null;

  if (queue) {
    const job = await queue.add(
      "execute-unsubscribe",
      {
        requestId: request.id,
        emailId,
        accountId: email.accountId,
        userId,
        mechanism,
      },
      {
        attempts: 2,
        backoff: {
          type: "exponential",
          delay: 3000,
        },
      }
    );
    jobId = job.id;
  }

  return {
    request,
    jobId,
  };
}

/**
 * Executes the confirmed unsubscription via RFC 8058 POST, HTTP GET, or Gmail mailto.
 *
 * @param {string} requestId - UnsubscribeRequest UUID
 * @returns {Promise<{ success: boolean, requestId: string, mechanism: string, executedAt: Date }>}
 */
export async function executeUnsubscription(requestId) {
  const request = await prisma.unsubscribeRequest.findUnique({
    where: { id: requestId },
    include: {
      email: {
        include: {
          account: true,
        },
      },
    },
  });

  if (!request) {
    throw new Error(`UnsubscribeRequest ${requestId} not found.`);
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

  const { email } = request;
  const { account } = email;

  try {
    if (executeRequesterOverride) {
      await executeRequesterOverride({ request, email, account });
    } else {
      // 1. Fetch live headers from Gmail to get target URL/mailto
      const client = await getAuthenticatedClient(account.id);
      const metadataParams = [
        "format=METADATA",
        "metadataHeaders=List-Unsubscribe",
        "metadataHeaders=List-Unsubscribe-Post",
      ].join("&");

      const response = await client.request({
        url: `https://gmail.googleapis.com/gmail/v1/users/me/messages/${email.id}?${metadataParams}`,
      });

      const headers = response.data?.payload?.headers || [];
      const listUnsub = headers.find((h) => h.name.toLowerCase() === "list-unsubscribe")?.value || null;
      const listUnsubPost = headers.find((h) => h.name.toLowerCase() === "list-unsubscribe-post")?.value || null;

      const parsed = parseListUnsubscribeHeader(listUnsub, listUnsubPost);

      if (parsed.httpUrl && request.mechanism === "HEADER_LINK") {
        if (parsed.isOneClick) {
          // RFC 8058 One-Click HTTP POST
          const postRes = await fetch(parsed.httpUrl, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: "List-Unsubscribe=One-Click",
            signal: AbortSignal.timeout(8000),
          });
          if (!postRes.ok && postRes.status !== 404) {
            console.warn(`[Unsubscribe] POST returned status ${postRes.status}`);
          }
        } else {
          // Standard HTTP GET
          await fetch(parsed.httpUrl, {
            method: "GET",
            signal: AbortSignal.timeout(8000),
          });
        }
      } else if (parsed.mailto && request.mechanism === "MAILTO") {
        // Construct and send RFC 2822 mailto message via Gmail API
        const rawMime = [
          `To: ${parsed.mailto.recipient}`,
          `Subject: ${parsed.mailto.subject || "Unsubscribe"}`,
          "Content-Type: text/plain; charset=utf-8",
          "",
          parsed.mailto.body || "Unsubscribe",
        ].join("\r\n");

        const base64Encoded = Buffer.from(rawMime).toString("base64url");
        await client.request({
          url: "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
          method: "POST",
          data: { raw: base64Encoded },
        });
      }
    }

    const executedAt = new Date();

    // Update UnsubscribeRequest to EXECUTED
    await prisma.unsubscribeRequest.update({
      where: { id: requestId },
      data: {
        status: "EXECUTED",
        executedAt,
      },
    });

    // Record immutable AuditLog entry
    await prisma.auditLog.create({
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
    });

    console.log(`✅ [Unsubscribe] Successfully executed unsubscription for request ${requestId} (${email.sender})`);

    return {
      success: true,
      requestId,
      mechanism: request.mechanism,
      executedAt,
    };
  } catch (error) {
    console.error(`❌ [Unsubscribe] Failed to execute unsubscription ${requestId}:`, error.message);

    await prisma.unsubscribeRequest.update({
      where: { id: requestId },
      data: { status: "FAILED" },
    });

    throw error;
  }
}

export default {
  parseListUnsubscribeHeader,
  getUnsubscribeDetails,
  createUnsubscribeRequest,
  executeUnsubscription,
  setExecuteRequesterOverride,
};

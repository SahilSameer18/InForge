import { performance } from "node:perf_hooks";
import {
  decodePubSubMessage,
  checkAndRecordDeduplication,
  releaseDeduplication,
  verifyPubSubToken,
  handlePubSubNotification,
} from "../services/pubsub.service.js";
import { sendSuccess, sendError } from "../utils/response.js";
import env from "../config/env.js";

/**
 * Handles incoming Google Cloud Pub/Sub push webhooks for Gmail mailbox events.
 * Enforces fast acknowledgment (<200ms, targeting <150ms) to satisfy Google's push SLA.
 *
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 */
export async function handleGmailPubSub(req, res) {
  const start = performance.now();

  // 1. Verify Pub/Sub webhook authentication token
  if (!verifyPubSubToken(req)) {
    return sendError(res, {
      statusCode: 401,
      message: "Unauthorized: Invalid or missing Pub/Sub verification token",
      errors: [{ message: "Webhook request failed authentication token validation." }],
    });
  }

  // 2. Decode base64 payload and extract message details
  let decoded;
  try {
    decoded = decodePubSubMessage(req.body);
  } catch (err) {
    return sendError(res, {
      statusCode: 400,
      message: "Malformed Google Pub/Sub push notification payload",
      errors: [{ message: err.message }],
    });
  }

  // 3. Check and record notification deduplication in Redis (10-minute TTL)
  const { isDuplicate, key: dedupKey } = await checkAndRecordDeduplication(
    decoded.messageId,
    decoded.historyId
  );

  if (isDuplicate) {
    const latencyMs = `${(performance.now() - start).toFixed(2)}ms`;
    return sendSuccess(res, {
      statusCode: 200,
      message: "Pub/Sub notification acknowledged (duplicate ignored)",
      data: {
        status: "DUPLICATE",
        duplicate: true,
        messageId: decoded.messageId,
        historyId: decoded.historyId,
        latencyMs,
      },
    });
  }

  // 4. Resolve account and enqueue prioritized sync job in BullMQ
  try {
    const result = await handlePubSubNotification(decoded);
    const latencyMs = `${(performance.now() - start).toFixed(2)}ms`;

    if (result.status === "IGNORED") {
      // Return HTTP 200 so Google Pub/Sub stops retrying notifications for unknown/deleted accounts
      return sendSuccess(res, {
        statusCode: 200,
        message: "Pub/Sub notification acknowledged (account not registered or disconnected)",
        data: {
          status: "IGNORED",
          reason: result.reason,
          emailAddress: decoded.emailAddress,
          latencyMs,
        },
      });
    }

    // HTTP 202 Accepted confirms receipt and background worker scheduling
    return sendSuccess(res, {
      statusCode: 202,
      message: "Pub/Sub real-time notification accepted and sync job enqueued",
      data: {
        status: "ENQUEUED",
        jobId: result.jobId,
        accountId: result.accountId,
        emailAddress: decoded.emailAddress,
        historyId: decoded.historyId,
        latencyMs,
      },
    });
  } catch (error) {
    console.error("❌ [WebhookController] Error processing Pub/Sub notification:", error);

    // Free the reservation so Google's retry of this 5xx is processed instead of dropped as a duplicate.
    await releaseDeduplication(dedupKey);

    return sendError(res, {
      statusCode: 500,
      message: "Internal server error processing Pub/Sub notification",
      errors: env.DEBUG_ERRORS === true ? [{ message: error.message }] : [],
    });
  }
}

/**
 * Endpoint verification probe for Google Cloud Console / health checkers.
 *
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 */
export async function verifyWebhookEndpoint(req, res) {
  return sendSuccess(res, {
    statusCode: 200,
    message: "InForge Gmail Pub/Sub webhook endpoint is active",
    data: {
      service: "pubsub-webhook",
      status: "ready",
      endpoint: "/api/webhooks/gmail/pubsub",
      timestamp: new Date().toISOString(),
    },
  });
}

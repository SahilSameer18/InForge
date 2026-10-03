import crypto from "node:crypto";
import prisma from "../lib/prisma.js";
import { getRedisClient } from "../config/redis.js";
import { enqueueSyncJob } from "./sync.service.js";
import { env } from "../config/env.js";

/**
 * Decodes and validates a Google Cloud Pub/Sub push notification payload.
 * Google encodes the message content as base64 in `message.data`.
 *
 * @param {Object} body - Incoming HTTP POST request body from Pub/Sub
 * @returns {{ messageId: string, publishTime: string, emailAddress: string, historyId: string, subscription: string|null, rawData: Object }}
 * @throws {Error} if body is invalid or missing required emailAddress / historyId
 */
export function decodePubSubMessage(body) {
  if (!body || typeof body !== "object") {
    throw new Error("Invalid Pub/Sub message: Request body must be a JSON object.");
  }

  if (!body.message && !body.data) {
    throw new Error("Invalid Pub/Sub message: Missing 'message' object.");
  }

  const message = body.message || body;

  if (!message.data || typeof message.data !== "string") {
    throw new Error("Invalid Pub/Sub message: Missing or invalid 'message.data' base64 string.");
  }

  let rawJson;
  try {
    rawJson = Buffer.from(message.data, "base64").toString("utf-8");
  } catch (err) {
    throw new Error(`Failed to decode base64 'message.data': ${err.message}`);
  }

  let parsedData;
  try {
    parsedData = JSON.parse(rawJson);
  } catch (err) {
    throw new Error(`Failed to parse decoded Pub/Sub payload as JSON (JSON parse error): ${err.message}`);
  }

  if (!parsedData || typeof parsedData !== "object") {
    throw new Error("Invalid Pub/Sub payload: Decoded content must be a JSON object.");
  }

  if (!parsedData.emailAddress || typeof parsedData.emailAddress !== "string") {
    throw new Error("Invalid Pub/Sub payload: 'emailAddress' string is required.");
  }

  if (parsedData.historyId === undefined || parsedData.historyId === null || String(parsedData.historyId).trim() === "") {
    throw new Error("Invalid Pub/Sub payload: 'historyId' is required.");
  }

  // Google always supplies messageId; if a malformed/forged push omits it, derive a stable id from
  // the payload itself so deduplication still works (a time-based id would make every replay unique).
  const messageId = String(
    message.messageId ||
      message.message_id ||
      `data_${crypto.createHash("sha256").update(message.data).digest("hex").slice(0, 32)}`
  );
  const publishTime = String(message.publishTime || message.publish_time || new Date().toISOString());
  const subscription = body.subscription ? String(body.subscription) : null;
  const emailAddress = parsedData.emailAddress.toLowerCase().trim();
  const historyId = String(parsedData.historyId);

  return {
    messageId,
    publishTime,
    emailAddress,
    historyId,
    subscription,
    rawData: parsedData,
  };
}

/**
 * Derives a deterministic deduplication key for a Pub/Sub notification.
 *
 * @param {string} messageId - Pub/Sub message ID
 * @param {string|number} historyId - Mailbox history ID
 * @returns {string} Redis key
 */
export function generateDeduplicationKey(messageId, historyId) {
  const hash = crypto
    .createHash("sha256")
    .update(`${String(messageId)}:${String(historyId)}`)
    .digest("hex");
  return `pubsub:dedup:${hash}`;
}

/**
 * Atomically checks and records notification deduplication in Redis.
 * Google Cloud Pub/Sub guarantees at-least-once delivery; duplicate pushes
 * are cached with a 10-minute (600s) TTL to eliminate redundant sync runs.
 *
 * @param {string} messageId
 * @param {string|number} historyId
 * @param {number} [ttlSeconds=600] - 10-minute deduplication window
 * @param {import("ioredis").Redis} [redisOverride=null] - Optional injected client
 * @returns {Promise<{ isDuplicate: boolean, key: string|null }>}
 */
export async function checkAndRecordDeduplication(
  messageId,
  historyId,
  ttlSeconds = 600,
  redisOverride = null
) {
  const redis = redisOverride || getRedisClient();

  if (!redis) {
    console.warn("⚠️ [PubSubService] Redis unavailable for deduplication. Allowing job to proceed.");
    return { isDuplicate: false, key: null };
  }

  const dedupKey = generateDeduplicationKey(messageId, historyId);

  try {
    // Atomic SET NX EX ensures only the first arrival acquires the reservation
    const result = await redis.set(dedupKey, "PROCESSED", "NX", "EX", ttlSeconds);
    const isDuplicate = result !== "OK";

    if (isDuplicate) {
      console.log(`[PubSubService] Duplicate push suppressed for key: ${dedupKey}`);
    }

    return { isDuplicate, key: dedupKey };
  } catch (error) {
    console.error(`❌ [PubSubService] Deduplication check error (${dedupKey}):`, error.message);
    // Graceful degradation: do not drop real-time syncs on Redis error
    return { isDuplicate: false, key: dedupKey };
  }
}

/**
 * Releases a deduplication reservation so a redelivered notification is processed again.
 * Called when handling failed AFTER the key was reserved: without this, Google's retry of a
 * failed push would be swallowed as a "duplicate" and the mailbox change would be lost.
 *
 * @param {string|null} key - Key returned by checkAndRecordDeduplication
 * @param {import("ioredis").Redis} [redisOverride=null]
 * @returns {Promise<void>}
 */
export async function releaseDeduplication(key, redisOverride = null) {
  const redis = redisOverride || getRedisClient();
  if (!redis || !key) return;

  try {
    await redis.del(key);
  } catch (error) {
    console.error(`❌ [PubSubService] Failed to release deduplication key (${key}):`, error.message);
  }
}

/**
 * Timing-safe authentication token verification for Google Cloud Pub/Sub push webhooks.
 * Inspects query parameters (?token=...), custom headers, or Bearer auth.
 *
 * Fail-closed: if no PUBSUB_VERIFICATION_TOKEN is configured the endpoint rejects EVERY request,
 * otherwise anyone who knows a user's email could forge pushes and trigger syncs for them.
 *
 * @param {import("express").Request} req
 * @param {string} [expectedTokenOverride=null] - For testing overrides
 * @returns {boolean} True if authorized, false otherwise
 */
export function verifyPubSubToken(req, expectedTokenOverride = null) {
  const expectedToken =
    expectedTokenOverride ||
    process.env.PUBSUB_VERIFICATION_TOKEN ||
    env.PUBSUB_VERIFICATION_TOKEN;

  if (!expectedToken) {
    console.error(
      "❌ [PubSubService] PUBSUB_VERIFICATION_TOKEN is not configured. Rejecting webhook (fail-closed)."
    );
    return false;
  }

  // Extract candidate token from query parameter or headers
  let candidate =
    req.query?.token ||
    req.query?.secret ||
    req.headers?.["x-pubsub-token"] ||
    req.headers?.["x-goog-channel-token"];

  if (!candidate && req.headers?.authorization) {
    const parts = req.headers.authorization.split(" ");
    if (parts.length === 2 && parts[0].toLowerCase() === "bearer") {
      candidate = parts[1];
    }
  }

  if (!candidate || typeof candidate !== "string") {
    return false;
  }

  const expectedBuf = Buffer.from(String(expectedToken));
  const candidateBuf = Buffer.from(String(candidate));

  if (expectedBuf.length !== candidateBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, candidateBuf);
}

/**
 * Resolves the destination email account and dispatches a prioritized sync job.
 *
 * @param {{ emailAddress: string, historyId: string, messageId: string }} decoded
 * @returns {Promise<{ status: string, accountId?: string, jobId?: string, reason?: string, emailAddress: string, historyId: string }>}
 */
export async function handlePubSubNotification(decoded) {
  const { emailAddress, historyId, messageId } = decoded;

  // 1. Resolve active account from database via associated user email
  const account = await prisma.emailAccount.findFirst({
    where: {
      user: {
        email: emailAddress,
      },
      status: "CONNECTED",
    },
    include: {
      user: true,
      syncState: true,
    },
  });

  if (!account) {
    console.warn(`[PubSubService] Received push for unregistered or disconnected account: ${emailAddress}`);
    return {
      status: "IGNORED",
      reason: "ACCOUNT_NOT_FOUND",
      emailAddress,
      historyId,
    };
  }

  // 2. Enqueue prioritized sync job into BullMQ
  const syncResult = await enqueueSyncJob({
    accountId: account.id,
    userId: account.userId,
    syncType: "PUBSUB",
    historyId,
    priority: 1, // Real-time push events take priority over bulk background manual syncs
  });

  console.log(`⚡ [PubSubService] Real-time sync enqueued for account ${account.id} (Job ID: ${syncResult.jobId})`);

  return {
    status: "ENQUEUED",
    accountId: account.id,
    jobId: syncResult.jobId,
    emailAddress,
    historyId,
  };
}

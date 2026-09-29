import { Redis } from "ioredis";
import env from "./env.js";

/**
 * Calculates bounded exponential backoff delay for Redis reconnection:
 * delay = min(50 * 2^times, 3000) ms
 *
 * @param {number} times - Consecutive reconnection attempt number
 * @returns {number} Backoff delay in milliseconds
 */
export function calculateRetryDelay(times) {
  const delay = Math.min(50 * Math.pow(2, times), 3000);
  return delay;
}

let redisClient = null;
let isReady = false;
let connectionState = "disconnected";

/**
 * Creates and configures the singleton ioredis client instance.
 *
 * @param {string} [customUrl] - Optional Redis connection URL override (useful for tests)
 * @returns {Redis|null} The initialized ioredis client
 */
export function createRedisClient(customUrl = null) {
  let url = customUrl || env.REDIS_URL;

  if (typeof url === "string") {
    url = url.trim().replace(/^["']|["']$/g, "");
  }

  if (!url) {
    console.warn("⚠️ [Redis] No REDIS_URL configured. Redis client is inactive (offline mode).");
    connectionState = "unconfigured";
    return null;
  }

  const isTls = url.startsWith("rediss://");

  const options = {
    // Required by BullMQ: allows workers to wait indefinitely for jobs without per-request retry caps
    maxRetriesPerRequest: null,
    // Serverless-friendly: avoids redundant PING before declaring connection ready
    enableReadyCheck: false,
    // Automatic reconnection with capped exponential backoff
    retryStrategy: (times) => {
      const delay = calculateRetryDelay(times);
      connectionState = "reconnecting";
      console.warn(`⚠️ [Redis] Reconnection attempt #${times} in ${delay}ms...`);
      return delay;
    },
    // Keepalive to prevent cloud firewalls from dropping idle sockets
    keepAlive: 10000,
    // Connection timeout
    connectTimeout: 10000,
  };

  if (isTls) {
    options.tls = {
      rejectUnauthorized: env.REDIS_TLS_REJECT_UNAUTHORIZED,
    };
  }

  const client = new Redis(url, options);

  // Non-crashing lifecycle event listeners
  client.on("connect", () => {
    connectionState = "connecting";
  });

  client.on("ready", () => {
    isReady = true;
    connectionState = "ready";
    console.log("⚡ [Redis] Connected and ready.");
  });

  client.on("error", (err) => {
    isReady = false;
    connectionState = "error";
    // Non-crashing: Log the error to stderr without letting it bubble as an unhandled rejection
    console.error("❌ [Redis] Connection error:", err.message || err);
  });

  client.on("close", () => {
    isReady = false;
    connectionState = "closed";
  });

  client.on("reconnecting", () => {
    isReady = false;
    connectionState = "reconnecting";
  });

  client.on("end", () => {
    isReady = false;
    connectionState = "ended";
  });

  return client;
}

/**
 * Returns the singleton Redis client instance, lazily initializing if necessary.
 *
 * @returns {Redis|null}
 */
export function getRedisClient() {
  if (!redisClient && env.REDIS_URL) {
    redisClient = createRedisClient();
  }
  return redisClient;
}

/**
 * Checks if the Redis client is currently connected and ready to process commands.
 *
 * @returns {boolean}
 */
export function isRedisReady() {
  return isReady;
}

/**
 * Returns the current connection state of Redis.
 *
 * @returns {string} One of: 'ready', 'connecting', 'reconnecting', 'closed', 'disconnected', 'unconfigured'
 */
export function getRedisState() {
  return connectionState;
}

/**
 * Gracefully closes the Redis connection and resets the singleton instance.
 */
export async function closeRedis() {
  if (redisClient) {
    try {
      isReady = false;
      connectionState = "closed";
      await Promise.race([
        redisClient.quit(),
        new Promise((resolve) => setTimeout(resolve, 1000)),
      ]);
    } catch {
      // Ignored
    } finally {
      try {
        redisClient.disconnect();
      } catch {
        // Ignored
      }
      redisClient = null;
    }
  }
}

export default getRedisClient;




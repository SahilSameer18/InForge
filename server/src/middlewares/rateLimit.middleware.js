import rateLimit from "express-rate-limit";
import { sendError } from "../utils/response.js";

/**
 * Rate limiting middleware for InForge Express API.
 * Configured with test-environment bypass to prevent blocking automated test suites.
 */

const isTest = process.env.NODE_ENV === "test";

const standardHandler = (message) => (req, res) => {
  return sendError(res, {
    statusCode: 429,
    message,
    errors: [{ message: "Too many requests. Please slow down and retry later." }],
  });
};

/**
 * General API Limiter: 200 requests per 15-minute window per IP.
 */
export const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  skip: () => isTest,
  standardHeaders: true,
  legacyHeaders: false,
  handler: standardHandler("Rate limit exceeded for general API requests."),
});

/**
 * Authentication Limiter: 30 requests per 15-minute window.
 * Guards OAuth initiation and callback endpoints from brute force.
 */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  skip: () => isTest,
  standardHeaders: true,
  legacyHeaders: false,
  handler: standardHandler("Too many authentication attempts. Please try again in 15 minutes."),
});

/**
 * Manual Sync Limiter: 10 requests per 1-minute window per IP.
 * Prevents exhausting Gmail API quotas through rapid button clicks.
 */
export const syncLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 10,
  skip: () => isTest,
  standardHeaders: true,
  legacyHeaders: false,
  handler: standardHandler("Manual sync rate limit exceeded. Please wait a moment before syncing again."),
});

/**
 * AI Draft Generation Limiter: 10 requests per 1-minute window per IP.
 * Draft generation spends Gemini quota, so it is bounded far more tightly than the general limiter
 * (a per-account daily cap additionally applies inside the service).
 */
export const draftGenerateLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 10,
  skip: () => isTest,
  standardHeaders: true,
  legacyHeaders: false,
  handler: standardHandler("Draft generation rate limit exceeded. Please wait a moment before generating again."),
});

/**
 * Draft Save Limiter: 20 requests per 1-minute window per IP.
 * Every save makes a Gmail API call (create or update a draft), so it is bounded tighter than the general limiter.
 */
export const draftSaveLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 20,
  skip: () => isTest,
  standardHeaders: true,
  legacyHeaders: false,
  handler: standardHandler("Draft save rate limit exceeded. Please wait a moment before saving again."),
});

/**
 * Webhook Limiter: 600 requests per 15-minute window per IP.
 * Accommodates real-time Google Pub/Sub push notification traffic spikes.
 */
export const webhookLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 600,
  skip: () => isTest,
  standardHeaders: true,
  legacyHeaders: false,
  handler: standardHandler("Webhook rate limit exceeded."),
});



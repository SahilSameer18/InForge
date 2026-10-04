import prisma from "../lib/prisma.js";
import logger from "../utils/logger.js";

/**
 * TrustScore Service - Bounded EMA & Sender Reputation (Phase 4.1 / 4.3)
 *
 * Implements bounded exponential moving average (weight w = 0.1) for sender trust.
 * Senders cannot farm trust (inbound volume never moves the score).
 * Trust is strictly advisory and NEVER alters Safety Engine decisions.
 */

export const TRUST_WEIGHT = 0.1;

export const TRUST_SIGNALS = {
  USER_APPROVED: 1.0,      // User approved an AI action on this sender
  USER_MARKED_SAFE: 1.0,   // User explicitly confirmed the sender as safe
  AUTO_NEWSLETTER: 0.6,    // Parsed as a newsletter (max once per sender per day)
  NEUTRAL_DEFAULT: 0.5,    // Baseline for unprofiled senders
  USER_REJECTED: 0.0,      // User rejected an action on this sender
  USER_REPORTED_SPAM: 0.0, // User flagged the sender as spam
};

/**
 * Computes the next trust score using bounded Exponential Moving Average.
 *
 * @param {number} currentScore - Existing score [0.0, 1.0] (defaults to 0.5)
 * @param {number} signal - Incoming signal value [0.0, 1.0]
 * @param {number} [weight=TRUST_WEIGHT] - Smoothing weight (default 0.1)
 * @returns {number} Clamped and rounded trust score in [0.0, 1.0]
 */
export function computeNextTrustScore(currentScore, signal, weight = TRUST_WEIGHT) {
  const safeCurrent = typeof currentScore === "number" ? currentScore : TRUST_SIGNALS.NEUTRAL_DEFAULT;
  const safeSignal = typeof signal === "number" ? signal : TRUST_SIGNALS.NEUTRAL_DEFAULT;
  const updated = safeCurrent * (1 - weight) + safeSignal * weight;
  return Math.min(1.0, Math.max(0.0, Math.round(updated * 1000) / 1000));
}

/**
 * Determines whether two Date instances fall on the same UTC calendar day.
 *
 * @param {Date} date1
 * @param {Date} date2
 * @returns {boolean}
 */
export function isSameUtcDay(date1, date2) {
  if (!date1 || !date2) return false;
  const d1 = new Date(date1);
  const d2 = new Date(date2);
  return (
    d1.getUTCFullYear() === d2.getUTCFullYear() &&
    d1.getUTCMonth() === d2.getUTCMonth() &&
    d1.getUTCDate() === d2.getUTCDate()
  );
}

/**
 * Retrieves or creates a SenderProfile for an account and sender domain.
 *
 * @param {string} accountId
 * @param {string} senderDomain
 * @returns {Promise<import("@prisma/client").SenderProfile>}
 */
export async function getOrCreateSenderProfile(accountId, senderDomain) {
  const normalizedDomain = senderDomain.toLowerCase().trim();
  return await prisma.senderProfile.upsert({
    where: {
      accountId_senderDomain: {
        accountId,
        senderDomain: normalizedDomain,
      },
    },
    create: {
      accountId,
      senderDomain: normalizedDomain,
      trustScore: TRUST_SIGNALS.NEUTRAL_DEFAULT,
      totalReceived: 0,
    },
    update: {},
  });
}

/**
 * Records a sender interaction signal and updates the bounded EMA trust score.
 *
 * Invariant: AUTO_NEWSLETTER signals are capped at at most once per calendar day
 * per sender domain to prevent email volume from skewing trust scores.
 *
 * @param {string} accountId
 * @param {string} senderDomain
 * @param {keyof typeof TRUST_SIGNALS} signalType
 * @param {Date} [timestamp=new Date()]
 * @returns {Promise<import("@prisma/client").SenderProfile>}
 */
export async function recordSenderInteraction(accountId, senderDomain, signalType, timestamp = new Date()) {
  const normalizedDomain = senderDomain.toLowerCase().trim();
  const signalValue = TRUST_SIGNALS[signalType];

  if (signalValue === undefined) {
    throw new Error(`Invalid trust signal type: "${signalType}"`);
  }

  const profile = await getOrCreateSenderProfile(accountId, normalizedDomain);

  // Enforce once-per-calendar-day cap on automated newsletter signals
  if (signalType === "AUTO_NEWSLETTER") {
    if (profile.lastNewsletterSignalAt && isSameUtcDay(profile.lastNewsletterSignalAt, timestamp)) {
      // Already applied a newsletter signal today; only increment totalReceived
      return await prisma.senderProfile.update({
        where: { id: profile.id },
        data: {
          totalReceived: { increment: 1 },
        },
      });
    }
  }

  const nextScore = computeNextTrustScore(profile.trustScore, signalValue);

  return await prisma.senderProfile.update({
    where: { id: profile.id },
    data: {
      trustScore: nextScore,
      totalReceived: { increment: 1 },
      ...(signalType === "AUTO_NEWSLETTER" ? { lastNewsletterSignalAt: new Date(timestamp) } : {}),
    },
  });
}

/**
 * Sets an explicit user override on a sender domain.
 *
 * @param {string} accountId
 * @param {string} senderDomain
 * @param {"ALWAYS_TRUST" | "ALWAYS_PROTECT" | null} override
 * @returns {Promise<import("@prisma/client").SenderProfile>}
 */
export async function setSenderOverride(accountId, senderDomain, override) {
  if (override !== null && override !== "ALWAYS_TRUST" && override !== "ALWAYS_PROTECT") {
    throw new Error(`Invalid sender override: "${override}". Must be ALWAYS_TRUST, ALWAYS_PROTECT, or null.`);
  }

  const normalizedDomain = senderDomain.toLowerCase().trim();
  await getOrCreateSenderProfile(accountId, normalizedDomain);

  return await prisma.senderProfile.update({
    where: {
      accountId_senderDomain: {
        accountId,
        senderDomain: normalizedDomain,
      },
    },
    data: {
      userOverride: override,
    },
  });
}

/**
 * Lists sender profiles for an account with optional search.
 *
 * @param {string} accountId
 * @param {Object} [options]
 * @param {number} [options.limit=50]
 * @param {number} [options.offset=0]
 * @param {string} [options.search]
 * @returns {Promise<{ profiles: import("@prisma/client").SenderProfile[], total: number }>}
 */
export async function listSenderProfiles(accountId, { limit = 50, offset = 0, search = null } = {}) {
  const where = {
    accountId,
    ...(search ? { senderDomain: { contains: search.toLowerCase().trim() } } : {}),
  };

  const [profiles, total] = await Promise.all([
    prisma.senderProfile.findMany({
      where,
      orderBy: [
        { totalReceived: "desc" },
        { trustScore: "desc" },
      ],
      take: limit,
      skip: offset,
    }),
    prisma.senderProfile.count({ where }),
  ]);

  return { profiles, total };
}

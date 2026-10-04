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

const SENDER_DOMAIN_PATTERN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/**
 * Strict hostname check for user-supplied sender domains (rejects spaces, paths, wildcards, IPs-as-names).
 *
 * @param {string} domain - Already lower-cased/trimmed
 * @returns {boolean}
 */
export function isValidSenderDomain(domain) {
  return typeof domain === "string" && SENDER_DOMAIN_PATTERN.test(domain);
}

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

  // INSERT ... ON CONFLICT DO NOTHING (createMany + skipDuplicates) is atomic. Prisma's upsert is NOT:
  // many concurrent first-time signals for a new sender raced and failed with a unique-constraint error.
  await prisma.senderProfile.createMany({
    data: [
      {
        accountId,
        senderDomain: normalizedDomain,
        trustScore: TRUST_SIGNALS.NEUTRAL_DEFAULT,
        totalReceived: 0,
      },
    ],
    skipDuplicates: true,
  });

  return await prisma.senderProfile.findUniqueOrThrow({
    where: {
      accountId_senderDomain: {
        accountId,
        senderDomain: normalizedDomain,
      },
    },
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

  const isNewsletterSignal = signalType === "AUTO_NEWSLETTER";

  // Make sure the row exists (atomic INSERT ... ON CONFLICT DO NOTHING), then serialise the
  // read-modify-write with a row lock. Concurrent signals for the same sender queue on the lock, so
  // each one reads the previous result: no lost updates, no double newsletter signal on one day, and
  // (unlike optimistic retries) no starvation however many arrive at once.
  await getOrCreateSenderProfile(accountId, normalizedDomain);

  return await prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT "id"::text AS id FROM "SenderProfile" WHERE "accountId" = ${accountId} AND "senderDomain" = ${normalizedDomain} FOR UPDATE`;

      const profile = await tx.senderProfile.findUniqueOrThrow({
        where: { accountId_senderDomain: { accountId, senderDomain: normalizedDomain } },
      });

      const cappedToday =
        isNewsletterSignal &&
        profile.lastNewsletterSignalAt &&
        isSameUtcDay(profile.lastNewsletterSignalAt, timestamp);

      // A capped newsletter signal only counts the email; the score does not move.
      const nextScore = cappedToday ? profile.trustScore : computeNextTrustScore(profile.trustScore, signalValue);

      return await tx.senderProfile.update({
        where: { id: profile.id },
        data: {
          trustScore: nextScore,
          totalReceived: { increment: 1 },
          ...(isNewsletterSignal && !cappedToday ? { lastNewsletterSignalAt: new Date(timestamp) } : {}),
        },
      });
    },
    { maxWait: 15000, timeout: 20000 }
  );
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

  const normalizedDomain = String(senderDomain || "").toLowerCase().trim();
  if (!isValidSenderDomain(normalizedDomain)) {
    const error = new Error("Invalid sender domain.");
    error.statusCode = 400;
    throw error;
  }

  // Profile change and its effect on already-open proposals commit together or not at all.
  return await prisma.$transaction(async (tx) => {
    // Race-safe create-if-missing (see getOrCreateSenderProfile), then set the override.
    await tx.senderProfile.createMany({
      data: [
        {
          accountId,
          senderDomain: normalizedDomain,
          trustScore: TRUST_SIGNALS.NEUTRAL_DEFAULT,
          totalReceived: 0,
        },
      ],
      skipDuplicates: true,
    });
    const profile = await tx.senderProfile.update({
      where: { accountId_senderDomain: { accountId, senderDomain: normalizedDomain } },
      data: { userOverride: override },
    });

    const openProposals = {
      status: "PROPOSED",
      email: { accountId, senderDomain: normalizedDomain },
    };

    if (override === "ALWAYS_PROTECT") {
      // Restrictive only (same scope as Rule 1): archive/trash proposals that are already open for this
      // sender become DENY, so a pre-existing proposal cannot be approved after the user protected it.
      await tx.actionProposal.updateMany({
        where: { ...openProposals, proposedAction: { in: ["ARCHIVE", "TRASH"] }, decision: { not: "DENY" } },
        data: {
          decision: "DENY",
          reason: "Rule 1 Invariant (ALWAYS_PROTECT): sender is protected by explicit user override.",
        },
      });
    } else if (override === "ALWAYS_TRUST") {
      // Advisory only: trusted senders are excluded from cleanup suggestions, so their open
      // suggestions are withdrawn. This never makes the Safety Engine more permissive.
      await tx.actionProposal.updateMany({
        where: openProposals,
        data: { status: "REJECTED" },
      });
    }

    return profile;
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

import prisma from "../lib/prisma.js";
import { sendSuccess, sendError } from "../utils/response.js";

const VALID_PROTECTED_CATEGORIES = Object.freeze([
  "FINANCIAL",
  "SECURITY_ALERT",
  "LEGAL",
  "EMPLOYMENT",
  "GOVERNMENT",
]);

const ALLOWLISTABLE_ACTIONS = Object.freeze(["LABEL", "ARCHIVE", "MARK_READ"]);

/**
 * Ensures default invariant policies exist for a user.
 */
async function ensureDefaultPolicies(userId) {
  const existing = await prisma.safetyPolicy.findMany({ where: { userId } });
  if (existing.length > 0) return existing;

  const defaultPolicies = VALID_PROTECTED_CATEGORIES.map((category) => ({
    userId,
    category,
    isProtected: true,
    minConfidence: 0.9,
    allowedActions: ["LABEL"],
  }));

  await prisma.safetyPolicy.createMany({
    data: defaultPolicies,
    skipDuplicates: true,
  });

  return prisma.safetyPolicy.findMany({ where: { userId } });
}

/**
 * Retrieves all safety policies for the authenticated user.
 * Endpoint: GET /api/safety/policies
 */
export async function getSafetyPolicies(req, res, next) {
  try {
    const policies = await ensureDefaultPolicies(req.user.id);

    return sendSuccess(res, {
      message: "Safety policies retrieved successfully.",
      data: {
        policies,
      },
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * Updates a safety policy for a specific protected category.
 * Enforces Rule 2: TRASH is rejected unconditionally.
 * Endpoint: PUT /api/safety/policies/:category
 */
export async function updateSafetyPolicy(req, res, next) {
  try {
    const category = String(req.params.category || "").toUpperCase().trim();

    if (!VALID_PROTECTED_CATEGORIES.includes(category)) {
      return sendError(res, {
        statusCode: 400,
        message: `Invalid protected category "${req.params.category}". Allowed: ${VALID_PROTECTED_CATEGORIES.join(", ")}`,
      });
    }

    const { isProtected, minConfidence, allowedActions } = req.body;
    const updateData = {};

    if (typeof isProtected === "boolean") {
      updateData.isProtected = isProtected;
    }

    if (minConfidence !== undefined) {
      const conf = parseFloat(minConfidence);
      if (Number.isNaN(conf) || conf < 0 || conf > 1) {
        return sendError(res, {
          statusCode: 400,
          message: "minConfidence must be a number between 0.0 and 1.0.",
        });
      }
      updateData.minConfidence = conf;
    }

    if (allowedActions !== undefined) {
      if (!Array.isArray(allowedActions)) {
        return sendError(res, {
          statusCode: 400,
          message: "allowedActions must be an array of action types.",
        });
      }

      const normalizedActions = allowedActions.map((a) => String(a).toUpperCase().trim());

      // Rule 2 Invariant: TRASH can NEVER be allowlisted
      if (normalizedActions.includes("TRASH")) {
        return sendError(res, {
          statusCode: 400,
          message: "Permanent deletion (TRASH) cannot be added to allowedActions in V1 (Rule 2 Invariant).",
        });
      }

      for (const act of normalizedActions) {
        if (!ALLOWLISTABLE_ACTIONS.includes(act)) {
          return sendError(res, {
            statusCode: 400,
            message: `Unsupported action "${act}" in allowedActions. Allowed: ${ALLOWLISTABLE_ACTIONS.join(", ")}`,
          });
        }
      }

      updateData.allowedActions = normalizedActions;
    }

    const policy = await prisma.safetyPolicy.upsert({
      where: {
        userId_category: {
          userId: req.user.id,
          category,
        },
      },
      update: updateData,
      create: {
        userId: req.user.id,
        category,
        isProtected: updateData.isProtected !== undefined ? updateData.isProtected : true,
        minConfidence: updateData.minConfidence !== undefined ? updateData.minConfidence : 0.9,
        allowedActions: updateData.allowedActions !== undefined ? updateData.allowedActions : ["LABEL"],
      },
    });

    return sendSuccess(res, {
      message: `Safety policy for ${category} updated successfully.`,
      data: {
        policy,
      },
    });
  } catch (error) {
    return next(error);
  }
}

export default {
  getSafetyPolicies,
  updateSafetyPolicy,
};

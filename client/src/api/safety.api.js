import api from "./client.js";

/**
 * Layer 4: API Service Layer (safety.api.js)
 *
 * Pure async functions mapping to backend safety policy endpoints.
 * Zero React dependencies, zero hooks, zero state.
 */

/**
 * Retrieves all safety policies for the authenticated user.
 * Auto-seeds default policies if none exist.
 *
 * @param {AbortSignal} [signal] - Optional AbortController signal
 * @returns {Promise<Array<{
 *   id: string,
 *   userId: string,
 *   category: string,
 *   isProtected: boolean,
 *   minConfidence: number,
 *   allowedActions: string[],
 *   createdAt: string,
 *   updatedAt: string
 * }>>}
 */
export async function getSafetyPolicies(signal = null) {
  const response = await api.get("/safety/policies", { signal });
  return response.data?.data?.policies || [];
}

/**
 * Updates a safety policy for a specific protected category.
 * Enforces Rule 2 (TRASH is strictly rejected).
 *
 * @param {string} category - Category name (FINANCIAL, SECURITY_ALERT, LEGAL, EMPLOYMENT, GOVERNMENT)
 * @param {Object} updates
 * @param {boolean} [updates.isProtected]
 * @param {number} [updates.minConfidence]
 * @param {string[]} [updates.allowedActions]
 * @param {AbortSignal} [signal]
 * @returns {Promise<Object>} Updated safety policy
 */
export async function updateSafetyPolicy(category, updates = {}, signal = null) {
  if (!category) throw new Error("updateSafetyPolicy: category is required.");
  const response = await api.put(`/safety/policies/${encodeURIComponent(category)}`, updates, { signal });
  return response.data?.data?.policy;
}

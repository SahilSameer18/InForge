import api from "./client.js";

/**
 * Layer 4: API Service Layer (recommendations.api.js)
 *
 * Pure async functions mapping to backend recommendations endpoints.
 * Zero React dependencies, zero hooks, zero state.
 */

/**
 * Retrieves a paginated list of recommendations / action proposals.
 *
 * @param {Object} [params]
 * @param {string} [params.status="PROPOSED"] - Filter by status (PROPOSED, APPROVED, REJECTED, EXECUTED, ALL)
 * @param {string} [params.decision] - Filter by safety decision (REQUIRE_APPROVAL, ALLOW_AUTO, DENY, ALL)
 * @param {number} [params.limit=20] - Number of proposals per page (max 100)
 * @param {string} [params.cursor] - Cursor for pagination
 * @param {AbortSignal} [signal] - Optional AbortController signal
 * @returns {Promise<{
 *   recommendations: Array<any>,
 *   nextCursor: string | null,
 *   limit: number
 * }>}
 */
export async function getRecommendations(params = {}, signal = null) {
  const response = await api.get("/recommendations", {
    params,
    signal,
  });
  return response.data?.data;
}

/**
 * Atomically approves an AI action proposal and triggers immediate Gmail execution.
 *
 * @param {string} id - Action proposal ID
 * @returns {Promise<{
 *   proposal: any,
 *   email: any,
 *   auditLog: any
 * }>}
 */
export async function approveRecommendation(id) {
  if (!id) throw new Error("approveRecommendation: proposal ID is required.");
  const response = await api.post(`/recommendations/${id}/approve`);
  return response.data?.data;
}

/**
 * Atomically rejects an AI action proposal without mutating Gmail.
 *
 * @param {string} id - Action proposal ID
 * @returns {Promise<{
 *   proposal: any
 * }>}
 */
export async function rejectRecommendation(id) {
  if (!id) throw new Error("rejectRecommendation: proposal ID is required.");
  const response = await api.post(`/recommendations/${id}/reject`);
  return response.data?.data;
}

export const recommendationsApi = {
  getRecommendations,
  approveRecommendation,
  rejectRecommendation,
};

export default recommendationsApi;



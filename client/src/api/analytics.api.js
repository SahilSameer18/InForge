import api from "./client.js";

/**
 * Layer 4: API Service Layer (analytics.api.js)
 *
 * Client methods mapping to backend Inbox Health Analytics REST endpoints.
 * Pure async functions with zero React dependencies or component state.
 */

/**
 * Retrieves lifetime aggregated health metrics (total received, clean rate, estimated time saved).
 *
 * @param {Object} [params]
 * @param {string} [params.accountId] - Optional account ID override
 * @param {AbortSignal} [signal] - Optional abort signal
 * @returns {Promise<{
 *   totalReceived: number,
 *   totalNewsletters: number,
 *   totalTimeSavedSeconds: number,
 *   avgReplyVelocityHours: number | null,
 *   cleanRate: number,
 *   currentReplyBacklog: number,
 *   weeksTracked: number
 * }>}
 */
export async function getAnalyticsSummary(params = {}, signal = null) {
  const response = await api.get("/analytics/summary", {
    params,
    signal,
  });
  return response.data?.data?.summary;
}

/**
 * Retrieves weekly inbox health report timeseries.
 *
 * @param {Object} [params]
 * @param {string} [params.accountId] - Optional account ID override
 * @param {number} [params.weeks=12] - Number of completed weeks (clamped 1-52)
 * @param {AbortSignal} [signal] - Optional abort signal
 * @returns {Promise<Array<{
 *   id: string,
 *   accountId: string,
 *   weekOf: string,
 *   totalReceived: number,
 *   newsletterCount: number,
 *   replyBacklog: number,
 *   cleanupSuggested: number,
 *   cleanRate: number,
 *   timeSavedSeconds: number,
 *   replyVelocityHours: number | null,
 *   generatedAt: string
 * }>>}
 */
export async function getWeeklyReports(params = {}, signal = null) {
  const response = await api.get("/analytics/weekly", {
    params,
    signal,
  });
  return response.data?.data?.reports || [];
}

export const analyticsApi = {
  getAnalyticsSummary,
  getWeeklyReports,
};

export default analyticsApi;

import api from "./client.js";

/**
 * Layer 4: API Service Layer (emails.api.js)
 *
 * Pure async functions mapping to backend email endpoints.
 * Zero React dependencies, zero hooks, zero state.
 */

/**
 * Retrieves a paginated list of emails with optional category and search filters.
 *
 * @param {Object} [params]
 * @param {string} [params.accountId] - Optional account ID override (defaults to active session account)
 * @param {string} [params.cursor] - Cursor for pagination
 * @param {number} [params.limit=25] - Items per page (max 100)
 * @param {string} [params.category] - Filter by category (ALL, NEWSLETTER, RECEIPT, PROTECTED, PERSONAL, UNCATEGORIZED)
 * @param {string} [params.search] - Full-text search string for sender or subject
 * @param {string} [params.sortBy="receivedAt"] - Sort field
 * @param {string} [params.sortOrder="desc"] - Sort direction (asc, desc)
 * @param {AbortSignal} [signal] - Optional AbortController signal
 * @returns {Promise<{
 *   emails: Array<any>,
 *   nextCursor: string | null,
 *   hasMore: boolean,
 *   totalCount?: number
 * }>}
 */
export async function getEmails(params = {}, signal = null) {
  const response = await api.get("/emails", {
    params,
    signal,
  });
  return response.data?.data;
}

/**
 * Retrieves full metadata and headers for a single email.
 *
 * @param {string} id - Email record ID
 * @param {AbortSignal} [signal]
 * @returns {Promise<any>}
 */
export async function getEmailById(id, signal = null) {
  const response = await api.get(`/emails/${id}`, { signal });
  return response.data?.data;
}

/**
 * Proxies email body content live from Gmail API in memory (zero DB persistence).
 *
 * @param {string} id - Email record ID
 * @param {AbortSignal} [signal]
 * @returns {Promise<{
 *   emailId: string,
 *   subject: string,
 *   bodyHtml: string | null,
 *   bodyText: string | null
 * }>}
 */
export async function getEmailBody(id, signal = null) {
  const response = await api.get(`/emails/${id}/body`, { signal });
  return response.data?.data;
}

export const emailsApi = {
  getEmails,
  getEmailById,
  getEmailBody,
};

export default emailsApi;


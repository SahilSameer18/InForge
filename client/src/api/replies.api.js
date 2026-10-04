import api from "./client.js";

/**
 * Layer 4: API Service Layer (replies.api.js)
 *
 * Client methods mapping to backend Reply Radar REST endpoints.
 * Pure async functions with zero React dependencies or component state.
 */

/**
 * Retrieves candidate threads that require a reply.
 *
 * @param {Object} [params]
 * @param {string} [params.accountId] - Optional account ID override
 * @param {string} [params.urgency] - Filter by urgency (CRITICAL, TODAY, THIS_WEEK, FLEXIBLE)
 * @param {number} [params.limit=50] - Number of items to retrieve (max 100)
 * @param {number} [params.offset=0] - Offset for pagination
 * @param {AbortSignal} [signal] - Optional abort signal
 * @returns {Promise<{
 *   threads: Array<any>,
 *   total: number,
 *   limit: number,
 *   offset: number
 * }>}
 */
export async function getReplyThreads(params = {}, signal = null) {
  const response = await api.get("/replies", {
    params,
    signal,
  });
  return response.data?.data;
}

/**
 * Retrieves thread summary, urgency, and draft status for a single thread.
 * Polling target for monitoring draft generation progress.
 *
 * @param {string} threadId - Gmail thread ID
 * @param {Object} [params]
 * @param {string} [params.accountId] - Optional account ID override
 * @param {AbortSignal} [signal]
 * @returns {Promise<any>}
 */
export async function getReplyThreadDetail(threadId, params = {}, signal = null) {
  const response = await api.get(`/replies/${threadId}`, {
    params,
    signal,
  });
  return response.data?.data;
}

/**
 * Enqueues asynchronous AI draft generation for a reply thread.
 * Returns HTTP 202 with status: GENERATING.
 *
 * @param {string} threadId - Gmail thread ID
 * @param {Object} [data]
 * @param {"PROFESSIONAL" | "CASUAL" | "FORMAL" | "DIRECT"} [data.tone="PROFESSIONAL"]
 * @param {string} [data.accountId] - Optional account ID
 * @param {AbortSignal} [signal]
 * @returns {Promise<{ status: string, threadId: string, replyThreadId: string }>}
 */
export async function generateReplyDraft(threadId, data = {}, signal = null) {
  const response = await api.post(`/replies/${threadId}/generate`, data, {
    signal,
  });
  return response.data?.data;
}

/**
 * Pushes a reply draft to native Gmail Drafts via users.drafts.create (Rule 7).
 * Clears the stored draft body from the database upon save.
 *
 * @param {string} threadId - Gmail thread ID
 * @param {Object} [data]
 * @param {string} [data.subject] - User-edited or AI-suggested subject
 * @param {string} [data.body] - User-edited or AI-suggested body
 * @param {string} [data.accountId] - Optional account ID
 * @param {AbortSignal} [signal]
 * @returns {Promise<{ draftId: string, threadId: string, gmailDraftId: string }>}
 */
export async function saveDraftToGmail(threadId, data = {}, signal = null) {
  const response = await api.post(`/replies/${threadId}/save-draft`, data, {
    signal,
  });
  return response.data?.data;
}

/**
 * Dismisses a reply thread from Reply Radar and purges any stored draft body text.
 *
 * @param {string} threadId - Gmail thread ID
 * @param {Object} [params]
 * @param {string} [params.accountId] - Optional account ID
 * @param {AbortSignal} [signal]
 * @returns {Promise<any>}
 */
export async function dismissReplyThread(threadId, params = {}, signal = null) {
  const response = await api.delete(`/replies/${threadId}/dismiss`, {
    params,
    signal,
  });
  return response.data?.data;
}

export default {
  getReplyThreads,
  getReplyThreadDetail,
  generateReplyDraft,
  saveDraftToGmail,
  dismissReplyThread,
};

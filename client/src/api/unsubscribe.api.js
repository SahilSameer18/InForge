import api from "./client.js";

/**
 * Layer 4: API Service Layer (unsubscribe.api.js)
 * Endpoints for RFC 2369 / RFC 8058 unsubscription flow.
 */

/**
 * Retrieves unsubscription options (header link, mailto) for an email.
 *
 * @param {string} emailId
 * @param {AbortSignal} [signal]
 * @returns {Promise<any>}
 */
export async function getUnsubscribeOptions(emailId, signal = null) {
  const response = await api.get(`/unsubscribe/${emailId}/options`, { signal });
  return response.data?.data;
}

/**
 * Confirms and enqueues an unsubscription request into the background worker queue.
 *
 * @param {string} emailId
 * @param {string} [mechanism]
 * @param {AbortSignal} [signal]
 * @returns {Promise<any>}
 */
export async function confirmUnsubscribe(emailId, mechanism = null, signal = null) {
  const response = await api.post(
    `/unsubscribe/${emailId}/confirm`,
    { mechanism },
    { signal }
  );
  return response.data?.data;
}

/**
 * Queries active unsubscription status for an email.
 *
 * @param {string} emailId
 * @param {AbortSignal} [signal]
 * @returns {Promise<any>}
 */
export async function getUnsubscribeStatus(emailId, signal = null) {
  const response = await api.get(`/unsubscribe/${emailId}/status`, { signal });
  return response.data?.data;
}

export default {
  getUnsubscribeOptions,
  confirmUnsubscribe,
  getUnsubscribeStatus,
};

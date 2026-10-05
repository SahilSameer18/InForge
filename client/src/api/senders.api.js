import api from "./client.js";

/**
 * Layer 4: API Service Layer (senders.api.js)
 *
 * Client methods mapping to backend Sender Memory & Trust REST endpoints.
 * Pure async functions with zero React dependencies or component state.
 */

/**
 * Retrieves paginated sender profiles with advisory trust scores and user overrides.
 *
 * @param {Object} [params]
 * @param {string} [params.accountId] - Optional account ID override
 * @param {number} [params.limit=50] - Items per page (max 100)
 * @param {number} [params.offset=0] - Offset for pagination
 * @param {string} [params.search] - Case-insensitive domain search query
 * @param {AbortSignal} [signal] - Optional abort signal
 * @returns {Promise<{
 *   profiles: Array<{
 *     id: string,
 *     accountId: string,
 *     senderDomain: string,
 *     trustScore: number,
 *     totalReceived: number,
 *     userOverride: "ALWAYS_TRUST" | "ALWAYS_PROTECT" | null,
 *     lastNewsletterSignalAt: string | null
 *   }>,
 *   total: number,
 *   limit: number,
 *   offset: number
 * }>}
 */
export async function getSenderProfiles(params = {}, signal = null) {
  const response = await api.get("/senders", {
    params,
    signal,
  });
  return response.data?.data;
}

/**
 * Updates or clears an explicit override on a sender domain.
 * Allowed values: "ALWAYS_TRUST" | "ALWAYS_PROTECT" | null.
 *
 * @param {string} domain - Sender domain (e.g., example.com)
 * @param {"ALWAYS_TRUST" | "ALWAYS_PROTECT" | null} override - Override type or null to clear
 * @param {string} [accountId] - Optional account ID override
 * @param {AbortSignal} [signal] - Optional abort signal
 * @returns {Promise<any>}
 */
export async function updateSenderOverride(domain, override, accountId = null, signal = null) {
  const cleanDomain = encodeURIComponent(String(domain || "").trim().toLowerCase());
  const payload = { override };
  if (accountId) {
    payload.accountId = accountId;
  }

  const response = await api.put(`/senders/${cleanDomain}/override`, payload, {
    signal,
  });
  return response.data?.data;
}

export const sendersApi = {
  getSenderProfiles,
  updateSenderOverride,
};

export default sendersApi;

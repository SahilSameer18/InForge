import apiClient from "./client.js";

/**
 * Layer 4: Pure API Service for Mailbox Synchronization.
 * Zero React state or hooks — strictly asynchronous network operations.
 */
export const syncApi = {
  /**
   * Triggers a manual mailbox sync for the given account.
   * @param {string} [accountId] - Target email account ID (optional, defaults to active account on server).
   * @param {object} [options] - Additional request options (e.g. AbortSignal).
   * @returns {Promise<object>} Sync execution result.
   */
  async triggerManualSync(accountId, options = {}) {
    const payload = accountId ? { accountId } : {};
    const response = await apiClient.post("/api/sync/manual", payload, {
      signal: options.signal,
    });
    return response.data?.data || response.data;
  },

  /**
   * Polls the synchronization state and history cursor for an email account.
   * @param {string} accountId - Target email account ID.
   * @param {object} [options] - Additional request options (e.g. AbortSignal).
   * @returns {Promise<object>} Current sync state details.
   */
  async getSyncStatus(accountId, options = {}) {
    if (!accountId) {
      throw new Error("accountId is required to fetch sync status.");
    }
    const response = await apiClient.get(`/api/sync/${encodeURIComponent(accountId)}/status`, {
      signal: options.signal,
    });
    return response.data?.data || response.data;
  },
};

export default syncApi;

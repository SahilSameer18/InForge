import api from "./client.js";

/**
 * Layer 4: API Service Layer (accounts.api.js)
 *
 * Async functions for managing connected Gmail tenant accounts.
 */

/**
 * Lists all connected Gmail accounts for the authenticated session.
 *
 * @returns {Promise<Array<{ id: string, email: string, status: string, lastSyncedAt: string }>>}
 */
export async function getAccounts() {
  const response = await api.get("/accounts");
  return response.data?.data;
}

/**
 * Permanently deletes and disconnects an account with cascading database purge.
 *
 * @param {string} id - The Account UUID to delete.
 * @returns {Promise<{ success: boolean, message: string }>}
 */
export async function deleteAccount(id) {
  const response = await api.delete(`/accounts/${id}`);
  return response.data;
}

export const accountsApi = {
  getAccounts,
  deleteAccount,
};

export default accountsApi;

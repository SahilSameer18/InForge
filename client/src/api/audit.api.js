import api from "./client.js";

/**
 * Layer 4: API Service Layer (audit.api.js)
 *
 * Pure async functions mapping to backend audit log endpoints.
 * Zero React dependencies, zero hooks, zero state.
 */

/**
 * Retrieves a paginated list of audit logs for the authenticated user.
 *
 * @param {Object} [params]
 * @param {number} [params.limit=20] - Number of logs per page
 * @param {string} [params.cursor] - Cursor for pagination
 * @param {boolean|string} [params.reverted] - Filter by reverted status
 * @param {AbortSignal} [signal] - Optional AbortController signal
 * @returns {Promise<{
 *   auditLogs: Array<any>,
 *   nextCursor: string | null,
 *   limit: number
 * }>}
 */
export async function getAuditLogs(params = {}, signal = null) {
  const response = await api.get("/audit", {
    params,
    signal,
  });
  return response.data?.data;
}

/**
 * Executes a 1-click rollback of a previously executed action in Gmail.
 *
 * @param {string} id - Audit log entry ID
 * @param {AbortSignal} [signal] - Optional AbortController signal
 * @returns {Promise<{
 *   auditLog: any,
 *   restoredEmailIds: string[]
 * }>}
 */
export async function undoAuditAction(id, signal = null) {
  if (!id) throw new Error("undoAuditAction: audit log ID is required.");
  const response = await api.post(`/audit/${id}/undo`, {}, { signal });
  return response.data?.data;
}


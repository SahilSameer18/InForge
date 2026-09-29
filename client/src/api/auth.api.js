import api from "./client.js";

/**
 * Layer 4: API Service Layer (auth.api.js)
 *
 * Pure async functions mapping to backend authentication endpoints.
 * Zero React dependencies, zero hooks, zero state.
 */

/**
 * Retrieves the current authenticated user session and connected accounts.
 *
 * @returns {Promise<{
 *   user: { id: string, email: string, createdAt: string },
 *   activeAccountId: string | null,
 *   accounts: Array<{ id: string, status: string, lastSyncedAt: string }>
 * }>}
 */
export async function getMe() {
  const response = await api.get("/me");
  return response.data?.data;
}

export const getCurrentUser = getMe;

/**
 * Terminates the active session by revoking the HTTP-only cookie.
 *
 * @returns {Promise<{ success: boolean, message: string }>}
 */
export async function logout() {
  const response = await api.post("/auth/logout");
  return response.data;
}

/**
 * Returns the Google OAuth 2.0 initiation entrypoint URL.
 *
 * @returns {string}
 */
export function getGoogleAuthUrl() {
  const backendBase =
    typeof import.meta !== "undefined" && import.meta.env?.VITE_API_URL
      ? import.meta.env.VITE_API_URL.replace(/\/+$/, "")
      : "";

  if (!backendBase) {
    return "/api/auth/google";
  }

  const prefix = backendBase.endsWith("/api")
    ? backendBase
    : `${backendBase}/api`;

  return `${prefix}/auth/google`;
}

export const authApi = {
  getCurrentUser,
  getMe: getCurrentUser,
  logout,
  getGoogleAuthUrl,
};

export default authApi;

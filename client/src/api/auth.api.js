import { apiClient } from "./client.js";

/**
 * Authentication API Service for InForge.
 */
export const authApi = {
  /**
   * Fetches current authenticated user profile, active account, and connected accounts.
   */
  async getMe() {
    const res = await apiClient.get("/me");
    return res.data;
  },

  /**
   * Terminates active session by clearing HTTP-only cookie.
   */
  async logout() {
    const res = await apiClient.post("/auth/logout");
    return res;
  },

  /**
   * URL to trigger Google OAuth 2.0 flow.
   */
  getGoogleAuthUrl() {
    return "/api/auth/google";
  },
};

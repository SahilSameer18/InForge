import { useContext, useCallback } from "react";
import { AuthContext, defaultAuthContext } from "../context/AuthContext.jsx";
import { logout as apiLogout, getCurrentUser } from "../api/auth.api.js";

/**
 * Normalizes Axios / API errors into human-readable messages.
 *
 * @param {any} error
 * @param {string} defaultMessage
 * @returns {string}
 */
export function extractError(error, defaultMessage = "An error occurred") {
  if (error?.response?.data?.message) {
    return error.response.data.message;
  }
  if (error?.response?.data?.error) {
    return error.response.data.error;
  }
  if (Array.isArray(error?.response?.data?.errors) && error.response.data.errors.length > 0) {
    return error.response.data.errors[0]?.message || error.response.data.errors[0];
  }
  if (error?.message) {
    return error.message;
  }
  return defaultMessage;
}

/**
 * Layer 2: Business Logic & Hook Layer (useAuth.js)
 *
 * Responsibilities:
 * - Coordinates loading states and error normalization.
 * - Encapsulates business workflows (handleLogout, handleRefreshUser).
 * - Exposes clean, high-level interface for presentation views.
 */
export function useAuth() {
  const context = useContext(AuthContext);
  const auth = context || defaultAuthContext;

  const {
    user,
    setUser,
    account,
    setAccount,
    accounts,
    setAccounts,
    loading,
    setLoading,
    isAuthenticated,
  } = auth;

  /**
   * Orchestrates the user logout workflow.
   */
  const handleLogout = useCallback(async () => {
    try {
      setLoading(true);
      await apiLogout();
    } catch (err) {
      console.warn("[useAuth] Logout warning:", extractError(err));
    } finally {
      setUser(null);
      setAccount(null);
      setAccounts([]);
      setLoading(false);
    }
  }, [setUser, setAccount, setAccounts, setLoading]);

  /**
   * Orchestrates refreshing the current authenticated user session.
   */
  const handleRefreshUser = useCallback(async () => {
    try {
      setLoading(true);
      const data = await getCurrentUser();
      if (data?.user) {
        setUser(data.user);
        setAccounts(data.accounts || []);
        const active =
          data.accounts?.find((a) => a.id === data.activeAccountId) ||
          data.accounts?.[0] ||
          null;
        setAccount(active);
      }
      return data;
    } catch (err) {
      throw new Error(extractError(err, "Failed to refresh user profile"), { cause: err });
    } finally {
      setLoading(false);
    }
  }, [setUser, setAccount, setAccounts, setLoading]);

  return {
    user,
    account,
    accounts,
    loading,
    isAuthenticated: Boolean(user) || isAuthenticated,
    handleLogout,
    logout: handleLogout,
    handleRefreshUser,
    refreshUser: handleRefreshUser,
    extractError,
  };
}

export default useAuth;

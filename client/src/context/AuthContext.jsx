import { createContext, useState, useEffect, useMemo } from "react";
import { getCurrentUser } from "../api/auth.api.js";
import { setLogoutCallback } from "../api/client.js";

export const defaultAuthContext = {
  user: null,
  setUser: () => {},
  account: null,
  setAccount: () => {},
  accounts: [],
  setAccounts: () => {},
  loading: true,
  setLoading: () => {},
  isAuthenticated: false,
};

export const AuthContext = createContext(defaultAuthContext);

/**
 * Layer 3: Global State & Lifecycle Layer (AuthContext.jsx)
 *
 * Responsibilities:
 * - Single source of truth for user and account state.
 * - Bootstrap check: invokes getCurrentUser() on mount.
 * - Circular dependency avoidance: registers logout callback with Axios client.
 */
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [account, setAccount] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);

  // Register Axios logout callback to clear React state on token revocation
  useEffect(() => {
    setLogoutCallback(() => {
      setUser(null);
      setAccount(null);
      setAccounts([]);
    });
    return () => setLogoutCallback(null);
  }, []);

  // Bootstrap session on mount / page refresh
  useEffect(() => {
    let isMounted = true;

    getCurrentUser()
      .then((data) => {
        if (!isMounted) return;
        if (data?.user) {
          setUser(data.user);
          setAccounts(data.accounts || []);
          const active =
            data.accounts?.find((a) => a.id === data.activeAccountId) ||
            data.accounts?.[0] ||
            null;
          setAccount(active);
        }
      })
      .catch((err) => {
        // 401 on initial load is expected for guest visitors
        if (err.response?.status !== 401 && err.status !== 401) {
          console.warn("[AuthContext] Bootstrap session warning:", err.message);
        }
      })
      .finally(() => {
        if (isMounted) {
          setLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const value = useMemo(
    () => ({
      user,
      setUser,
      account,
      setAccount,
      accounts,
      setAccounts,
      loading,
      setLoading,
      isAuthenticated: Boolean(user),
    }),
    [user, account, accounts, loading]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

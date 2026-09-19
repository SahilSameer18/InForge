/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useState, useEffect, useCallback, useMemo } from "react";
import { authApi } from "../api/auth.api.js";

const defaultAuthContext = {
  user: null,
  account: null,
  accounts: [],
  loading: true,
  isAuthenticated: false,
  error: null,
  logout: async () => {},
  refreshUser: async () => {},
};

export const AuthContext = createContext(defaultAuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [account, setAccount] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const syncProfile = useCallback((data) => {
    if (data && data.user) {
      setUser(data.user);
      setAccounts(data.accounts || []);
      const active =
        data.accounts?.find((a) => a.id === data.activeAccountId) ||
        data.accounts?.[0] ||
        null;
      setAccount(active);
    } else {
      setUser(null);
      setAccount(null);
      setAccounts([]);
    }
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      setError(null);
      const data = await authApi.getMe();
      syncProfile(data);
    } catch (err) {
      if (err.status !== 401) {
        console.warn("[AuthContext] Refresh user failed:", err.message);
        setError(err.message || "Session resolution failed");
      }
      setUser(null);
      setAccount(null);
      setAccounts([]);
    } finally {
      setLoading(false);
    }
  }, [syncProfile]);

  useEffect(() => {
    let isMounted = true;

    authApi
      .getMe()
      .then((data) => {
        if (!isMounted) return;
        syncProfile(data);
      })
      .catch((err) => {
        if (!isMounted) return;
        if (err.status !== 401) {
          console.warn("[AuthContext] Initial session resolution error:", err.message);
          setError(err.message || "Session resolution failed");
        }
        setUser(null);
        setAccount(null);
        setAccounts([]);
      })
      .finally(() => {
        if (isMounted) {
          setLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [syncProfile]);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch (err) {
      console.warn("[AuthContext] Logout warning:", err.message);
    } finally {
      setUser(null);
      setAccount(null);
      setAccounts([]);
      setLoading(false);
    }
  }, []);

  const value = useMemo(
    () => ({
      user,
      account,
      accounts,
      loading,
      isAuthenticated: Boolean(user),
      error,
      logout,
      refreshUser,
    }),
    [user, account, accounts, loading, error, logout, refreshUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  return context || defaultAuthContext;
}
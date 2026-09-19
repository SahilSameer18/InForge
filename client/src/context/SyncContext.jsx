import { createContext, useState, useCallback, useMemo } from "react";
import { syncApi } from "../api/sync.api.js";

export const defaultSyncContext = {
  isSyncing: false,
  setIsSyncing: () => {},
  lastSyncedAt: null,
  setLastSyncedAt: () => {},
  syncStatus: "IDLE", // IDLE | SYNCING | COMPLETED | FAILED
  setSyncStatus: () => {},
  syncError: null,
  setSyncError: () => {},
  syncResult: null,
  setSyncResult: () => {},
  triggerSync: async () => {},
};

export const SyncContext = createContext(defaultSyncContext);

/**
 * Layer 3: Global State & Lifecycle Layer (SyncContext.jsx)
 *
 * Responsibilities:
 * - Single source of truth for background synchronization status.
 * - Manages active sync runs, optimistic progress, and error tracking.
 */
export function SyncProvider({ children }) {
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  const [syncStatus, setSyncStatus] = useState("IDLE");
  const [syncError, setSyncError] = useState(null);
  const [syncResult, setSyncResult] = useState(null);

  const triggerSync = useCallback(async (accountId) => {
    setIsSyncing(true);
    setSyncStatus("SYNCING");
    setSyncError(null);

    try {
      const result = await syncApi.triggerManualSync(accountId);
      setSyncResult(result);
      setSyncStatus("COMPLETED");
      setLastSyncedAt(new Date().toISOString());
      return result;
    } catch (err) {
      const message = err.response?.data?.message || err.message || "Failed to trigger mailbox sync.";
      setSyncError(message);
      setSyncStatus("FAILED");
      throw err;
    } finally {
      setIsSyncing(false);
    }
  }, []);

  const value = useMemo(
    () => ({
      isSyncing,
      setIsSyncing,
      lastSyncedAt,
      setLastSyncedAt,
      syncStatus,
      setSyncStatus,
      syncError,
      setSyncError,
      syncResult,
      setSyncResult,
      triggerSync,
    }),
    [isSyncing, lastSyncedAt, syncStatus, syncError, syncResult, triggerSync]
  );

  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export default SyncContext;

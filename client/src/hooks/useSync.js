import { useContext, useCallback } from "react";
import { SyncContext, defaultSyncContext } from "../context/SyncContext.jsx";
import { extractError } from "./useAuth.js";

/**
 * Layer 2: Business Logic & Hook Layer (useSync.js)
 *
 * Responsibilities:
 * - Coordinates background sync workflows and polling.
 * - Extracts and normalizes network error messages.
 * - Provides safe fallbacks when invoked outside SyncProvider.
 */
export function useSync() {
  const context = useContext(SyncContext);
  const sync = context || defaultSyncContext;

  const {
    isSyncing,
    lastSyncedAt,
    syncStatus,
    syncError,
    syncResult,
    triggerSync: rawTriggerSync,
  } = sync;

  const handleTriggerSync = useCallback(
    async (accountId) => {
      try {
        return await rawTriggerSync(accountId);
      } catch (err) {
        const message = extractError(err, "Mailbox synchronization failed.");
        throw new Error(message, { cause: err });
      }
    },
    [rawTriggerSync]
  );

  return {
    isSyncing,
    lastSyncedAt,
    syncStatus,
    syncError,
    syncResult,
    triggerSync: handleTriggerSync,
  };
}

export default useSync;

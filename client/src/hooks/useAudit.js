import { useState, useEffect, useCallback, useRef } from "react";
import { getAuditLogs, undoAuditAction } from "../api/audit.api.js";
import { extractError } from "./useAuth.js";

/**
 * Layer 2: Custom Hook for Action History & Rollback (useAudit.js)
 *
 * Responsibilities:
 * - Coordinates paginated fetching of immutable AuditLog records.
 * - Handles filtering by active vs reverted mutations.
 * - Orchestrates 1-click optimistic rollback with automatic rollback on error.
 * - Manages AbortController request cancellation to avoid race conditions.
 */
export function useAudit(initialFilter = "ALL") {
  const [auditLogs, setAuditLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const [undoingId, setUndoingId] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [filter, setFilterState] = useState(initialFilter);
  const [nextCursor, setNextCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);

  const abortControllerRef = useRef(null);

  // Initial fetch and refetch when filter changes
  useEffect(() => {
    let isMounted = true;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    abortControllerRef.current = new AbortController();
    const signal = abortControllerRef.current.signal;

    const params = {
      limit: 20,
    };

    if (filter === "ACTIVE") {
      params.reverted = false;
    } else if (filter === "REVERTED") {
      params.reverted = true;
    }

    getAuditLogs(params, signal)
      .then((data) => {
        if (!isMounted) return;
        if (data) {
          const items = data.auditLogs || [];
          setAuditLogs(items);
          setNextCursor(data.nextCursor || null);
          setHasMore(Boolean(data.nextCursor));
        }
        setError(null);
      })
      .catch((err) => {
        if (!isMounted) return;
        if (err.name === "AbortError" || err.name === "CanceledError" || err.code === "ERR_CANCELED") {
          return;
        }
        setError(extractError(err, "Failed to load audit history."));
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [filter]);

  /**
   * Loads the next page of audit logs using cursor pagination.
   */
  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore || !nextCursor) return;

    setLoadingMore(true);
    try {
      const params = {
        limit: 20,
        cursor: nextCursor,
      };

      if (filter === "ACTIVE") {
        params.reverted = false;
      } else if (filter === "REVERTED") {
        params.reverted = true;
      }

      const data = await getAuditLogs(params);
      if (data) {
        const items = data.auditLogs || [];
        setAuditLogs((prev) => [...prev, ...items]);
        setNextCursor(data.nextCursor || null);
        setHasMore(Boolean(data.nextCursor));
      }
    } catch (err) {
      setError(extractError(err, "Failed to load more audit records."));
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, hasMore, nextCursor, filter]);

  /**
   * Refreshes the audit log timeline.
   */
  const refresh = useCallback(async () => {
    setLoading(true);
    setNextCursor(null);
    try {
      const params = { limit: 20 };
      if (filter === "ACTIVE") params.reverted = false;
      else if (filter === "REVERTED") params.reverted = true;

      const data = await getAuditLogs(params);
      if (data) {
        setAuditLogs(data.auditLogs || []);
        setNextCursor(data.nextCursor || null);
        setHasMore(Boolean(data.nextCursor));
      }
      setError(null);
    } catch (err) {
      setError(extractError(err, "Failed to refresh audit history."));
    } finally {
      setLoading(false);
    }
  }, [filter]);

  /**
   * Executes 1-click Undo rollback on an executed action.
   *
   * @param {string} auditLogId
   */
  const undo = useCallback(
    async (auditLogId) => {
      if (!auditLogId || undoingId) return;

      const target = auditLogs.find((l) => l.id === auditLogId);
      if (!target) return;

      if (target.reverted) {
        setFeedback({
          type: "error",
          message: "This action has already been reverted.",
        });
        return;
      }

      // Optimistic update: mark as reverted in local timeline
      const previousLogs = [...auditLogs];
      setAuditLogs((prev) =>
        prev.map((l) =>
          l.id === auditLogId
            ? { ...l, reverted: true, revertedAt: new Date().toISOString() }
            : l
        )
      );
      setUndoingId(auditLogId);
      setFeedback(null);

      try {
        const result = await undoAuditAction(auditLogId);
        if (result?.auditLog) {
          setAuditLogs((prev) =>
            prev.map((l) => (l.id === auditLogId ? result.auditLog : l))
          );
        }
        setFeedback({
          type: "success",
          message: `Successfully rolled back ${target.actionType}. Restored previous Gmail label state.`,
        });
      } catch (err) {
        // Rollback optimistic update on error
        setAuditLogs(previousLogs);
        setFeedback({
          type: "error",
          message: extractError(err, "Failed to revert action in Gmail."),
        });
      } finally {
        setUndoingId(null);
      }
    },
    [auditLogs, undoingId]
  );

  const setFilter = useCallback((newFilter) => {
    setFilterState(newFilter);
    setLoading(true);
    setNextCursor(null);
  }, []);

  const clearFeedback = useCallback(() => {
    setFeedback(null);
  }, []);

  return {
    auditLogs,
    loading,
    loadingMore,
    error,
    undoingId,
    feedback,
    filter,
    hasMore,
    undo,
    loadMore,
    refresh,
    setFilter,
    clearFeedback,
  };
}

export default useAudit;



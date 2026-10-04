import { useState, useEffect, useCallback, useRef } from "react";
import {
  getRecommendations,
  approveRecommendation,
  rejectRecommendation,
} from "../api/recommendations.api.js";
import { extractError } from "./useAuth.js";

/**
 * Layer 2: Custom Hook for Recommendations Hub (useRecommendations.js)
 *
 * Responsibilities:
 * - Coordinates proposal data fetching, cursor-based pagination, and status/decision filtering.
 * - Manages AbortController request cancellation to eliminate race conditions.
 * - Provides optimistic approval and rejection with automatic rollback on error.
 * - Exposes action feedback state for real-time user notification toasts.
 */
export function useRecommendations(initialStatus = "PROPOSED", initialDecision = "ALL") {
  const [recommendations, setRecommendations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const [status, setStatusState] = useState(initialStatus);
  const [decision, setDecisionState] = useState(initialDecision);
  const [nextCursor, setNextCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [actionInProgressId, setActionInProgressId] = useState(null);
  const [feedback, setFeedback] = useState(null);

  const abortControllerRef = useRef(null);

  const fetchRecommendations = useCallback(
    async (isLoadMore = false) => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      abortControllerRef.current = new AbortController();
      const signal = abortControllerRef.current.signal;

      try {
        if (isLoadMore) {
          setLoadingMore(true);
        } else {
          setLoading(true);
        }
        setError(null);

        const params = {
          limit: 20,
          status: status !== "ALL" ? status : undefined,
          decision: decision !== "ALL" ? decision : undefined,
          cursor: isLoadMore ? nextCursor : undefined,
        };

        const result = await getRecommendations(params, signal);

        if (result) {
          const items = result.recommendations || [];
          setRecommendations((prev) => (isLoadMore ? [...prev, ...items] : items));
          setNextCursor(result.nextCursor || null);
          setHasMore(Boolean(result.nextCursor));
        }
      } catch (err) {
        if (err.name === "AbortError" || err.name === "CanceledError" || err.code === "ERR_CANCELED") {
          return;
        }
        setError(extractError(err, "Failed to load action recommendations."));
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [status, decision, nextCursor]
  );

  // Initial fetch and refetch when filters change
  useEffect(() => {
    let isMounted = true;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    abortControllerRef.current = new AbortController();
    const signal = abortControllerRef.current.signal;

    const params = {
      limit: 20,
      status: status !== "ALL" ? status : undefined,
      decision: decision !== "ALL" ? decision : undefined,
    };

    getRecommendations(params, signal)
      .then((result) => {
        if (!isMounted) return;
        if (result) {
          const items = result.recommendations || [];
          setRecommendations(items);
          setNextCursor(result.nextCursor || null);
          setHasMore(Boolean(result.nextCursor));
        }
      })
      .catch((err) => {
        if (!isMounted) return;
        if (err.name === "AbortError" || err.name === "CanceledError" || err.code === "ERR_CANCELED") {
          return;
        }
        setError(extractError(err, "Failed to load action recommendations."));
      })
      .finally(() => {
        if (isMounted) {
          setLoading(false);
        }
      });

    return () => {
      isMounted = false;
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [status, decision]);

  /**
   * Approves a proposal with optimistic UI update and server execution.
   *
   * @param {string} proposalId
   * @returns {Promise<{ok: boolean, error?: string}>} so batch callers can count real outcomes
   */
  const approve = useCallback(
    async (proposalId) => {
      if (!proposalId || actionInProgressId) return { ok: false, error: "Another action is in progress." };

      const target = recommendations.find((r) => r.id === proposalId);
      if (!target) return { ok: false, error: "Proposal not found." };

      // Invariant guard: DENY cannot be approved
      if (target.decision === "DENY") {
        setFeedback({
          type: "error",
          message: "Vetoed by Safety Engine: Rule 1 invariant protects this email from automated actions.",
        });
        return { ok: false, error: "Blocked by the Safety Engine." };
      }

      // Optimistic removal from active review list
      const previousList = [...recommendations];
      setRecommendations((prev) => prev.filter((r) => r.id !== proposalId));
      setActionInProgressId(proposalId);
      setFeedback(null);

      try {
        const result = await approveRecommendation(proposalId);
        setFeedback({
          type: "success",
          message: `Approved: Executed ${target.proposedAction} on Gmail. Snapshot recorded in Audit Ledger.`,
          actionType: target.proposedAction,
          emailSubject: target.email?.subject || "Email",
          auditLog: result?.auditLog,
        });
        return { ok: true };
      } catch (err) {
        // Rollback optimistic removal on error
        setRecommendations(previousList);
        const message = extractError(err, "Failed to approve proposal. It may have already been processed.");
        setFeedback({ type: "error", message });
        return { ok: false, error: message };
      } finally {
        setActionInProgressId(null);
      }
    },
    [recommendations, actionInProgressId]
  );

  /**
   * Rejects a proposal with optimistic UI update.
   *
   * @param {string} proposalId
   */
  const reject = useCallback(
    async (proposalId) => {
      if (!proposalId || actionInProgressId) return;

      const target = recommendations.find((r) => r.id === proposalId);
      if (!target) return;

      // Optimistic removal
      const previousList = [...recommendations];
      setRecommendations((prev) => prev.filter((r) => r.id !== proposalId));
      setActionInProgressId(proposalId);
      setFeedback(null);

      try {
        await rejectRecommendation(proposalId);
        setFeedback({
          type: "info",
          message: `Dismissed proposal for "${target.email?.subject || "email"}" without mutating Gmail.`,
        });
      } catch (err) {
        // Rollback optimistic removal
        setRecommendations(previousList);
        setFeedback({
          type: "error",
          message: extractError(err, "Failed to dismiss proposal."),
        });
      } finally {
        setActionInProgressId(null);
      }
    },
    [recommendations, actionInProgressId]
  );

  const setStatus = useCallback((newStatus) => {
    setStatusState(newStatus);
    setNextCursor(null);
  }, []);

  const setDecision = useCallback((newDecision) => {
    setDecisionState(newDecision);
    setNextCursor(null);
  }, []);

  const loadMore = useCallback(() => {
    if (!loadingMore && hasMore) {
      fetchRecommendations(true);
    }
  }, [loadingMore, hasMore, fetchRecommendations]);

  const refresh = useCallback(() => {
    setNextCursor(null);
    fetchRecommendations(false);
  }, [fetchRecommendations]);

  const clearFeedback = useCallback(() => {
    setFeedback(null);
  }, []);

  return {
    recommendations,
    loading,
    loadingMore,
    error,
    status,
    decision,
    hasMore,
    actionInProgressId,
    feedback,
    approve,
    reject,
    setStatus,
    setDecision,
    loadMore,
    refresh,
    clearFeedback,
  };
}

export default useRecommendations;

import { useState, useEffect, useCallback, useRef } from "react";
import { getSafetyPolicies, updateSafetyPolicy } from "../api/safety.api.js";
import { extractError } from "./useAuth.js";

/**
 * Layer 2: Custom Hook for Safety Center (useSafety.js)
 *
 * Responsibilities:
 * - Fetches and caches the user's SafetyPolicy rows for protected categories.
 * - Manages optimistic updates with automatic rollback on rejection.
 * - Enforces client-side invariant rules (e.g. TRASH cannot be added to allowed actions).
 * - Exposes real-time feedback toast state.
 */
export function useSafety() {
  const [policies, setPolicies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingCategory, setSavingCategory] = useState(null);
  const [error, setError] = useState(null);
  const [feedback, setFeedback] = useState(null);

  const abortControllerRef = useRef(null);

  // Initial fetch with AbortController and isMounted pattern
  useEffect(() => {
    let isMounted = true;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    abortControllerRef.current = new AbortController();
    const signal = abortControllerRef.current.signal;

    getSafetyPolicies(signal)
      .then((data) => {
        if (!isMounted) return;
        setPolicies(data || []);
        setError(null);
      })
      .catch((err) => {
        if (!isMounted) return;
        if (err.name === "AbortError" || err.name === "CanceledError" || err.code === "ERR_CANCELED") {
          return;
        }
        setError(extractError(err, "Failed to load safety policies."));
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
  }, []);

  /**
   * Refreshes the active safety policies from the backend.
   */
  const refreshPolicies = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getSafetyPolicies();
      setPolicies(data || []);
    } catch (err) {
      setError(extractError(err, "Failed to refresh safety policies."));
    } finally {
      setLoading(false);
    }
  }, []);

  /**
   * Updates a safety policy for a category with optimistic UI updates.
   *
   * @param {string} category
   * @param {Object} updates
   */
  const updatePolicy = useCallback(
    async (category, updates = {}) => {
      if (!category || savingCategory) return;

      // Invariant check: TRASH is never allowed
      if (Array.isArray(updates.allowedActions) && updates.allowedActions.includes("TRASH")) {
        setFeedback({
          type: "error",
          message: "Rule 2 Invariant: TRASH can never be allowlisted under any circumstance.",
        });
        return;
      }

      const previousPolicies = [...policies];
      const targetIndex = policies.findIndex((p) => p.category === category);
      if (targetIndex === -1) return;

      // Optimistic update
      const updatedList = [...policies];
      updatedList[targetIndex] = {
        ...updatedList[targetIndex],
        ...updates,
      };
      setPolicies(updatedList);
      setSavingCategory(category);
      setFeedback(null);

      try {
        const saved = await updateSafetyPolicy(category, updates);
        if (saved) {
          // Sync saved response
          setPolicies((current) =>
            current.map((p) => (p.category === category ? saved : p))
          );
        }
        setFeedback({
          type: "success",
          message: `Updated safety policy for ${category}. Invariant boundaries verified.`,
        });
      } catch (err) {
        // Rollback on server error
        setPolicies(previousPolicies);
        setFeedback({
          type: "error",
          message: extractError(err, `Failed to update policy for ${category}.`),
        });
      } finally {
        setSavingCategory(null);
      }
    },
    [policies, savingCategory]
  );

  const clearFeedback = useCallback(() => {
    setFeedback(null);
  }, []);

  return {
    policies,
    loading,
    savingCategory,
    error,
    feedback,
    updatePolicy,
    refreshPolicies,
    clearFeedback,
  };
}

export default useSafety;



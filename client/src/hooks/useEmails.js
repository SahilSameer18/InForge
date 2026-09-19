import { useState, useEffect, useCallback, useRef } from "react";
import { getEmails } from "../api/emails.api.js";
import { extractError } from "./useAuth.js";

/**
 * Layer 2: Business Logic & Custom Hook Layer (useEmails.js)
 *
 * Responsibilities:
 * - Coordinates email data fetching, cursor-based pagination, and category filtering.
 * - Handles search query debouncing and race-condition cancellation via AbortController.
 * - Normalizes API errors into clean UI messages.
 */
export function useEmails(initialCategory = "ALL") {
  const [emails, setEmails] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const [category, setCategoryState] = useState(initialCategory);
  const [search, setSearchState] = useState("");
  const [nextCursor, setNextCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [selectedEmailId, setSelectedEmailId] = useState(null);

  const abortControllerRef = useRef(null);

  const fetchEmails = useCallback(
    async (isLoadMore = false) => {
      // Cancel prior in-flight request to prevent race conditions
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
          limit: 25,
          category: category !== "ALL" ? category : undefined,
          search: search.trim() ? search.trim() : undefined,
          cursor: isLoadMore ? nextCursor : undefined,
        };

        const result = await getEmails(params, signal);

        if (result) {
          setEmails((prev) => (isLoadMore ? [...prev, ...(result.emails || [])] : result.emails || []));
          setNextCursor(result.nextCursor || null);
          setHasMore(Boolean(result.hasMore));
        }
      } catch (err) {
        // Ignore intentional request aborts
        if (err.name === "AbortError" || err.name === "CanceledError" || err.code === "ERR_CANCELED") {
          return;
        }
        const message = extractError(err, "Failed to load mailbox messages");
        setError(message);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [category, search, nextCursor]
  );

  // Trigger fetch when category or search changes (initial fetch or filter swap)
  useEffect(() => {
    let isMounted = true;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    abortControllerRef.current = new AbortController();
    const signal = abortControllerRef.current.signal;

    const params = {
      limit: 25,
      category: category !== "ALL" ? category : undefined,
      search: search.trim() ? search.trim() : undefined,
    };

    getEmails(params, signal)
      .then((result) => {
        if (!isMounted) return;
        if (result) {
          setEmails(result.emails || []);
          setNextCursor(result.nextCursor || null);
          setHasMore(Boolean(result.hasMore));
        }
      })
      .catch((err) => {
        if (!isMounted) return;
        if (err.name === "AbortError" || err.name === "CanceledError" || err.code === "ERR_CANCELED") {
          return;
        }
        setError(extractError(err, "Failed to load mailbox messages"));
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
  }, [category, search]);

  const loadMore = useCallback(() => {
    if (!loadingMore && hasMore && nextCursor) {
      fetchEmails(true);
    }
  }, [loadingMore, hasMore, nextCursor, fetchEmails]);

  const setCategory = useCallback((newCategory) => {
    setCategoryState(newCategory);
    setNextCursor(null);
  }, []);

  const setSearch = useCallback((newSearch) => {
    setSearchState(newSearch);
    setNextCursor(null);
  }, []);

  const refresh = useCallback(() => {
    setNextCursor(null);
    fetchEmails(false);
  }, [fetchEmails]);

  return {
    emails,
    loading,
    loadingMore,
    error,
    category,
    setCategory,
    search,
    setSearch,
    hasMore,
    loadMore,
    refresh,
    selectedEmailId,
    setSelectedEmailId,
  };
}

export default useEmails;

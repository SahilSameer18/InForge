import { useState, useEffect, useCallback } from "react";
import {
  Reply,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Filter,
} from "lucide-react";
import { toast } from "sonner";
import { getReplyThreads, dismissReplyThread } from "../api/replies.api.js";
import ReplyThreadCard from "../components/replies/ReplyThreadCard.jsx";
import DraftEditorModal from "../components/replies/DraftEditorModal.jsx";
import { Skeleton } from "../components/ui/Skeleton.jsx";

const URGENCY_FILTERS = [
  { id: "ALL", label: "All threads" },
  { id: "CRITICAL", label: "Critical" },
  { id: "TODAY", label: "Due today" },
  { id: "THIS_WEEK", label: "This week" },
  { id: "FLEXIBLE", label: "Flexible" },
];

export default function RepliesPage() {
  const [threads, setThreads] = useState([]);
  const [total, setTotal] = useState(0);
  const [selectedUrgency, setSelectedUrgency] = useState("ALL");
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState(null);

  // Modal State
  const [activeThread, setActiveThread] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [dismissingIds, setDismissingIds] = useState(new Set());

  // Fetch threads with urgency filter
  const fetchThreads = useCallback(async (urgencyFilter = selectedUrgency, background = false) => {
    if (background) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }
    setError(null);

    try {
      const params = {
        limit: 50,
        offset: 0,
      };
      if (urgencyFilter && urgencyFilter !== "ALL") {
        params.urgency = urgencyFilter;
      }

      const data = await getReplyThreads(params);
      setThreads(data?.threads || []);
      setTotal(data?.total || 0);
    } catch (err) {
      console.error("[RepliesPage] Failed to fetch reply candidates:", err);
      const msg = err.response?.data?.message || err.message || "Failed to load reply threads.";
      setError(msg);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [selectedUrgency]);

  // Initial load and filter change
  useEffect(() => {
    let isSubscribed = true;

    async function load() {
      setIsLoading(true);
      setError(null);
      try {
        const params = { limit: 50, offset: 0 };
        if (selectedUrgency !== "ALL") {
          params.urgency = selectedUrgency;
        }
        const data = await getReplyThreads(params);
        if (isSubscribed) {
          setThreads(data?.threads || []);
          setTotal(data?.total || 0);
        }
      } catch (err) {
        if (isSubscribed) {
          const msg = err.response?.data?.message || err.message || "Failed to load reply threads.";
          setError(msg);
        }
      } finally {
        if (isSubscribed) {
          setIsLoading(false);
        }
      }
    }

    load();

    return () => {
      isSubscribed = false;
    };
  }, [selectedUrgency]);

  // Open modal
  const handleOpenDraftModal = (thread) => {
    setActiveThread(thread);
    setIsModalOpen(true);
  };

  // Close modal
  const handleCloseDraftModal = () => {
    setIsModalOpen(false);
    setActiveThread(null);
  };

  // Update a single thread in place when modified in modal
  const handleThreadUpdated = (updatedThread) => {
    setThreads((prev) =>
      prev
        .map((t) => (t.threadId === updatedThread.threadId ? { ...t, ...updatedThread } : t))
        .filter((t) => t.state !== "DISMISSED" && t.state !== "ANSWERED")
    );
    if (activeThread?.threadId === updatedThread.threadId) {
      setActiveThread((prev) => ({ ...prev, ...updatedThread }));
    }
  };

  // Dismiss a thread
  const handleDismissThread = async (threadId) => {
    setDismissingIds((prev) => new Set(prev).add(threadId));

    try {
      await dismissReplyThread(threadId);
      toast.success("Thread dismissed from Reply Radar.");
      setThreads((prev) => prev.filter((t) => t.threadId !== threadId));
      setTotal((prev) => Math.max(0, prev - 1));
    } catch (err) {
      const msg = err.response?.data?.message || err.message || "Failed to dismiss thread.";
      toast.error(msg);
    } finally {
      setDismissingIds((prev) => {
        const next = new Set(prev);
        next.delete(threadId);
        return next;
      });
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6 pb-20 md:pb-8">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div className="w-9 h-9 rounded-lg bg-[var(--accent-primary-subtle)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
              <Reply className="w-5 h-5" />
            </div>
            <h1 className="font-display font-semibold text-2xl text-[var(--text-primary)] tracking-tight">
              Reply Radar
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
            Review urgent threads needing a reply. Draft AI responses that you inspect and send directly from Gmail.
          </p>
        </div>

        <button
          type="button"
          onClick={() => fetchThreads(selectedUrgency, true)}
          disabled={isLoading || isRefreshing}
          aria-label="Refresh reply threads"
          className="btn-secondary touch-target min-h-[44px] px-4 py-2 text-xs font-medium text-[var(--text-primary)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] rounded-lg transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 self-start sm:self-auto shadow-xs"
        >
          <RefreshCw className={`w-4 h-4 ${isRefreshing ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Urgency Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-2 scrollbar-none">
        <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mr-2 flex items-center gap-1 shrink-0">
          <Filter className="w-3.5 h-3.5" />
          Filter:
        </span>
        {URGENCY_FILTERS.map((filter) => {
          const isSelected = selectedUrgency === filter.id;
          return (
            <button
              key={filter.id}
              type="button"
              onClick={() => setSelectedUrgency(filter.id)}
              disabled={isLoading}
              className={`touch-target min-h-[44px] px-3.5 py-2 rounded-lg text-xs font-medium transition-colors shrink-0 cursor-pointer ${
                isSelected
                  ? "bg-[var(--accent-primary)] text-white shadow-xs font-semibold"
                  : "bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] border border-[var(--border-subtle)]"
              }`}
            >
              {filter.label}
            </button>
          );
        })}
      </div>

      {/* Error State */}
      {error && (
        <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/20 text-red-700 dark:text-red-400 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="flex-1 text-xs">
            <p className="font-semibold">Unable to load reply threads</p>
            <p className="mt-0.5">{error}</p>
            <button
              type="button"
              onClick={() => fetchThreads(selectedUrgency)}
              className="mt-2 text-xs font-semibold underline hover:no-underline cursor-pointer"
            >
              Try again
            </button>
          </div>
        </div>
      )}

      {/* Loading Skeletons */}
      {isLoading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="p-5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-primary)] space-y-3"
            >
              <div className="flex items-center justify-between">
                <Skeleton width="90px" height="24px" />
                <Skeleton width="60px" height="16px" />
              </div>
              <Skeleton width="180px" height="18px" />
              <Skeleton width="100%" height="22px" />
              <Skeleton width="95%" height="32px" />
              <div className="flex items-center justify-between pt-3 border-t border-[var(--border-subtle)]">
                <Skeleton width="80px" height="36px" />
                <Skeleton width="110px" height="36px" />
              </div>
            </div>
          ))}
        </div>
      ) : threads.length === 0 ? (
        /* Empty State */
        <div className="p-12 text-center rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-secondary)] flex flex-col items-center justify-center max-w-lg mx-auto">
          <div className="w-12 h-12 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mb-4">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <h2 className="font-display font-medium text-lg text-[var(--text-primary)] mb-1">
            All caught up!
          </h2>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed max-w-md mb-6">
            {selectedUrgency === "ALL"
              ? "No threads currently require a reply. InForge continuously monitors your inbox for actionable inbound emails."
              : `No threads found matching the "${selectedUrgency.toLowerCase()}" urgency filter.`}
          </p>
          {selectedUrgency !== "ALL" && (
            <button
              type="button"
              onClick={() => setSelectedUrgency("ALL")}
              className="btn-secondary touch-target min-h-[44px] px-4 py-2 text-xs font-medium text-[var(--text-primary)] bg-[var(--bg-primary)] border border-[var(--border-subtle)] rounded-lg hover:bg-[var(--bg-tertiary)] transition-colors cursor-pointer"
            >
              View all threads
            </button>
          )}
        </div>
      ) : (
        /* Threads Grid */
        <div>
          <div className="flex items-center justify-between mb-3 text-xs text-[var(--text-muted)]">
            <span>
              Showing {threads.length} of {total} thread{total !== 1 ? "s" : ""}
            </span>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {threads.map((thread) => (
              <ReplyThreadCard
                key={thread.threadId}
                thread={thread}
                onOpenDraftModal={handleOpenDraftModal}
                onDismiss={handleDismissThread}
                isDismissing={dismissingIds.has(thread.threadId)}
              />
            ))}
          </div>
        </div>
      )}

      {/* Draft Editor Modal */}
      <DraftEditorModal
        key={activeThread?.threadId || "none"}
        isOpen={isModalOpen}
        thread={activeThread}
        onClose={handleCloseDraftModal}
        onThreadUpdated={handleThreadUpdated}
      />
    </div>
  );
}

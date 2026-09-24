import { useMemo } from "react";
import { Link } from "react-router-dom";
import {
  History,
  CheckCircle2,
  AlertCircle,
  X,
  RefreshCw,
  ArrowRight,
  Filter,
} from "lucide-react";
import { useAudit } from "../hooks/useAudit.js";
import AuditTimelineItem from "../components/audit/AuditTimelineItem.jsx";
import { Skeleton } from "../components/ui/Skeleton.jsx";
import Button from "../components/ui/Button.jsx";

const FILTER_TABS = [
  { id: "ALL", label: "All History" },
  { id: "ACTIVE", label: "Active Mutations" },
  { id: "REVERTED", label: "Reverted Actions" },
];

/**
 * Page: AuditLogPage.jsx (Subphase 2.8)
 *
 * Immutable Action History timeline with live 1-click Undo rollback execution.
 */
export default function AuditLogPage() {
  const {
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
  } = useAudit("ALL");

  // Metrics summary
  const metrics = useMemo(() => {
    const total = auditLogs.length;
    const reverted = auditLogs.filter((l) => l.reverted).length;
    const active = total - reverted;
    return { total, active, reverted };
  }, [auditLogs]);

  return (
    <div className="space-y-8 animate-in fade-in duration-200 pb-20">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs text-[var(--accent-primary)] font-semibold uppercase tracking-wider">
              Immutable Ledger
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-medium border border-[var(--brass)]/30 bg-[var(--brass-subtle)] text-[var(--brass)]">
              Subphase 2.8
            </span>
          </div>
          <h1 className="font-display font-bold text-2xl sm:text-3xl text-[var(--text-primary)] tracking-tight mt-1">
            Action History & Audit Trail
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Every mailbox mutation recorded with pre-state snapshots and 1-click Undo.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Link
            to="/triage"
            className="btn-secondary text-xs px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-tertiary)] text-[var(--text-primary)] transition-colors flex items-center gap-1.5"
          >
            <span>Triage Hub</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>

          <Button
            variant="secondary"
            onClick={refresh}
            disabled={loading}
            className="text-xs flex items-center gap-2 min-h-[44px]"
            aria-label="Refresh audit history"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {/* Real-time Feedback Toast */}
      {feedback && (
        <div
          role="status"
          className={`p-4 rounded-xl border flex items-center justify-between gap-3 animate-in fade-in ${
            feedback.type === "error"
              ? "border-red-500/30 bg-red-500/10 text-red-300"
              : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
          }`}
        >
          <div className="flex items-center gap-2 text-xs">
            {feedback.type === "error" ? (
              <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={clearFeedback}
            className="hover:opacity-75"
            aria-label="Dismiss message"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Metrics Summary Strip */}
      <div className="grid grid-cols-3 gap-3">
        <div className="panel-raised p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] flex flex-col items-center justify-center text-center">
          <span className="font-mono text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
            {metrics.total}
          </span>
          <span className="text-xs text-[var(--text-muted)] font-medium">Total Recorded</span>
        </div>

        <div className="panel-raised p-4 rounded-xl border border-emerald-500/20 bg-emerald-500/10 flex flex-col items-center justify-center text-center">
          <span className="font-mono text-xl sm:text-2xl font-bold text-emerald-400">
            {metrics.active}
          </span>
          <span className="text-xs text-emerald-400/90 font-medium">Active (Reversible)</span>
        </div>

        <div className="panel-raised p-4 rounded-xl border border-amber-500/20 bg-amber-500/10 flex flex-col items-center justify-center text-center">
          <span className="font-mono text-xl sm:text-2xl font-bold text-amber-400">
            {metrics.reverted}
          </span>
          <span className="text-xs text-amber-400/90 font-medium">Reverted Actions</span>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] pb-3">
        <Filter className="w-4 h-4 text-[var(--text-muted)] ml-1" />
        {FILTER_TABS.map((tab) => {
          const isActive = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors min-h-[44px] ${
                isActive
                  ? "bg-[var(--accent-primary)] text-white shadow-sm"
                  : "bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] border border-[var(--border-subtle)]"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Loading Skeletons */}
      {loading && (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="panel-raised p-6 rounded-2xl border border-[var(--border-subtle)] space-y-3"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Skeleton variant="circular" className="w-10 h-10" />
                  <div className="space-y-1.5">
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-3 w-48" />
                  </div>
                </div>
                <Skeleton className="h-9 w-28 rounded-xl" />
              </div>
              <Skeleton className="h-6 w-full rounded-lg" />
            </div>
          ))}
        </div>
      )}

      {/* Error Fallback */}
      {!loading && error && (
        <div
          role="alert"
          className="p-6 rounded-2xl border border-red-500/20 bg-red-500/5 text-center space-y-3"
        >
          <AlertCircle className="w-8 h-8 text-red-400 mx-auto" />
          <h3 className="font-display font-semibold text-sm text-[var(--text-primary)]">
            Failed to Load Audit History
          </h3>
          <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto">{error}</p>
          <Button variant="secondary" onClick={refresh} className="text-xs">
            Retry
          </Button>
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && auditLogs.length === 0 && (
        <div className="panel-raised rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[var(--steel-subtle)] text-[var(--steel)] flex items-center justify-center mx-auto border border-[var(--border-subtle)]">
            <History className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="font-display font-semibold text-base text-[var(--text-primary)]">
              No Action History Recorded
            </h3>
            <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
              When recommendations are approved or automated actions execute, immutable
              snapshots of your Gmail labels are stored here for 1-click rollback.
            </p>
          </div>
          <Link
            to="/triage"
            className="btn-primary inline-flex items-center gap-1.5 text-xs px-4 py-2 rounded-xl"
          >
            <span>Review Proposals in Triage</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      )}

      {/* Timeline List */}
      {!loading && !error && auditLogs.length > 0 && (
        <div className="space-y-4">
          {auditLogs.map((log) => (
            <AuditTimelineItem
              key={log.id}
              log={log}
              onUndo={undo}
              isUndoing={undoingId === log.id}
            />
          ))}

          {/* Load More Button */}
          {hasMore && (
            <div className="text-center pt-4">
              <Button
                variant="secondary"
                onClick={loadMore}
                disabled={loadingMore}
                className="text-xs min-h-[44px] px-6"
              >
                {loadingMore ? "Loading more records..." : "Load Older Actions"}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

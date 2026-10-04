import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ShieldCheck,
  ListChecks,
  Info,
  RefreshCw,
  ArrowRight,
  AlertCircle,
  X,
  History,
  SlidersHorizontal,
  CheckCircle2,
} from "lucide-react";
import { useRecommendations } from "../hooks/useRecommendations.js";
import ProposalCard from "../components/recommendations/ProposalCard.jsx";
import { SkeletonProposalGrid } from "../components/ui/Skeleton.jsx";
import Button from "../components/ui/Button.jsx";

const STATUS_TABS = [
  { id: "PROPOSED", label: "Needs review" },
  { id: "APPROVED", label: "Approved" },
  { id: "REJECTED", label: "Dismissed" },
  { id: "ALL", label: "All" },
];

const DECISION_FILTERS = [
  { id: "ALL", label: "All suggestions" },
  { id: "REQUIRE_APPROVAL", label: "Needs approval" },
  { id: "ALLOW_AUTO", label: "Safe to approve" },
  { id: "DENY", label: "Blocked" },
];

export default function TriagePage() {
  const {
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
  } = useRecommendations("PROPOSED", "ALL");

  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await refresh();
    setIsRefreshing(false);
  };

  const pendingCount = recommendations.length;

  return (
    <div className="max-w-6xl mx-auto space-y-6 sm:space-y-8 animate-in fade-in duration-150">
      {/* =========================================================================
          PAGE HEADER
          ========================================================================= */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[var(--text-primary)] tracking-tight">
            Review suggestions
          </h1>
          <p className="font-body text-xs sm:text-sm text-[var(--text-secondary)]">
            Every suggested action waits here for your decision. Nothing changes in Gmail until you approve it.
          </p>
        </div>

        {/* Header Badges & Actions */}
        <div className="flex items-center gap-3 shrink-0">
          {status === "PROPOSED" && !loading && (
            <span
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-mono text-xs font-semibold bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
              aria-label={`${pendingCount} proposals awaiting review`}
            >
              <span className="w-2 h-2 rounded-full bg-[var(--accent-primary)] animate-pulse" />
              <span>{pendingCount} pending</span>
            </span>
          )}

          <Link
            to="/clean"
            className="btn-secondary text-xs font-mono px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-tertiary)] text-[var(--text-primary)] transition-colors inline-flex items-center gap-1.5 touch-target stamp-press"
          >
            <ListChecks className="w-3.5 h-3.5" />
            <span>Clean Center</span>
          </Link>

          <Button
            variant="secondary"
            size="sm"
            onClick={handleRefresh}
            disabled={isRefreshing || loading}
            aria-label="Refresh proposals"
            className="text-xs font-mono gap-1.5 touch-target stamp-press"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {/* =========================================================================
          REAL-TIME FEEDBACK / AUDIT BANNER
          ========================================================================= */}
      {feedback && (
        <div
          role="status"
          aria-live="polite"
          className={`p-4 rounded-xl border flex items-center justify-between gap-3 text-xs font-body transition-all duration-200 animate-in slide-in-from-top-2 ${
            feedback.type === "success"
              ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
              : feedback.type === "error"
              ? "bg-[var(--rust-subtle)] border-[var(--rust)]/30 text-[var(--rust)]"
              : "bg-[var(--bg-secondary)] border-[var(--border-subtle)] text-[var(--text-primary)]"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : feedback.type === "error" ? (
              <AlertCircle className="w-4 h-4 text-[var(--rust)] shrink-0" />
            ) : (
              <Info className="w-4 h-4 text-[var(--steel)] shrink-0" />
            )}
            <span className="truncate">{feedback.message}</span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {feedback.type === "success" && (
              <Link
                to="/history"
                className="font-mono text-xs underline underline-offset-2 hover:opacity-80 flex items-center gap-1"
              >
                <span>Action history</span>
                <ArrowRight className="w-3 h-3" />
              </Link>
            )}
            <button
              onClick={clearFeedback}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors p-1"
              aria-label="Dismiss message"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* =========================================================================
          FILTER TOOLBAR
          ========================================================================= */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2">
        {/* Status Filter Tabs */}
        <div
          role="tablist"
          aria-label="Filter proposals by status"
          className="inline-flex p-1 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] gap-1 overflow-x-auto max-w-full"
        >
          {STATUS_TABS.map((tab) => {
            const isActive = status === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                onClick={() => setStatus(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-body font-medium transition-all whitespace-nowrap cursor-pointer touch-target ${
                  isActive
                    ? "bg-[var(--bg-primary)] text-[var(--text-primary)] shadow-xs font-semibold"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Decision Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 mr-1" />
          {DECISION_FILTERS.map((df) => {
            const isActive = decision === df.id;
            return (
              <button
                key={df.id}
                onClick={() => setDecision(df.id)}
                className={`px-3 py-2 min-h-[44px] rounded-md text-xs transition-all whitespace-nowrap cursor-pointer border ${
                  isActive
                    ? "bg-[var(--accent-primary-subtle)] text-[var(--accent-primary)] border-[var(--accent-primary)]/40 font-semibold"
                    : "bg-transparent text-[var(--text-muted)] border-transparent hover:border-[var(--border-subtle)]"
                }`}
              >
                {df.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* =========================================================================
          MAIN CARDS VIEWPORT
          ========================================================================= */}
      {loading ? (
        <SkeletonProposalGrid count={4} />
      ) : error ? (
        /* Error State */
        <div className="panel-raised p-8 rounded-2xl border border-[var(--rust)]/30 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-[var(--rust-subtle)] text-[var(--rust)] flex items-center justify-center mx-auto border border-[var(--rust)]/20">
            <AlertCircle className="w-6 h-6" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h2 className="font-display font-semibold text-lg text-[var(--text-primary)]">
              Could not load suggestions
            </h2>
            <p className="font-body text-xs text-[var(--text-secondary)]">{error}</p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => refresh()}>
            Retry
          </Button>
        </div>
      ) : recommendations.length === 0 ? (
        /* Empty State */
        <div className="panel-raised p-8 sm:p-12 rounded-2xl border border-[var(--border-subtle)] text-center space-y-5">
          <div className="btn-notch w-14 h-14 bg-[var(--steel-subtle)] text-[var(--steel)] flex items-center justify-center mx-auto border border-[var(--border-subtle)] shadow-xs">
            <ShieldCheck className="w-7 h-7" />
          </div>

          <div className="space-y-2 max-w-md mx-auto">
            <h2 className="font-display font-semibold text-xl text-[var(--text-primary)]">
              {status === "PROPOSED"
                ? "Nothing needs your approval"
                : "No Proposals Found"}
            </h2>
            <p className="font-body text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
              {status === "PROPOSED"
                ? "You are all caught up. New suggestions appear here as mail arrives."
                : "No proposals match the current filter selection."}
            </p>
          </div>

          <div className="pt-2 flex items-center justify-center gap-3">
            <Link to="/inbox">
              <Button variant="secondary" size="sm" className="gap-2">
                <span>Open inbox</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            </Link>
            <Link to="/history">
              <Button variant="outline" size="sm" className="gap-2">
                <History className="w-3.5 h-3.5" />
                <span>Action history</span>
              </Button>
            </Link>
          </div>
        </div>
      ) : (
        /* Recommendations Grid */
        <div className="space-y-6">
          <div
            className="grid grid-cols-1 md:grid-cols-2 gap-4 lg:gap-6"
            aria-label="Action proposals"
          >
            {recommendations.map((proposal) => (
              <ProposalCard
                key={proposal.id}
                proposal={proposal}
                onApprove={approve}
                onReject={reject}
                isProcessing={actionInProgressId === proposal.id}
              />
            ))}
          </div>

          {/* Load More Button */}
          {hasMore && (
            <div className="text-center pt-4">
              <Button
                variant="secondary"
                size="sm"
                onClick={loadMore}
                isLoading={loadingMore}
                className="font-mono text-xs gap-2"
              >
                <span>Load More Proposals</span>
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

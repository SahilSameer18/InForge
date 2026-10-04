import { useState, useMemo, useCallback } from "react";
import { Link } from "react-router-dom";
import {
  ListChecks,
  Eye,
  ShieldCheck,
  RefreshCw,
  History,
  Archive,
  Tag,
  MailCheck,
  ArrowRight,
  AlertCircle,
  X,
  SlidersHorizontal,
  CheckCircle2,
} from "lucide-react";
import { useRecommendations } from "../hooks/useRecommendations.js";
import DryRunModal from "../components/recommendations/DryRunModal.jsx";
import BatchActionBar from "../components/recommendations/BatchActionBar.jsx";
import { SkeletonProposalGrid } from "../components/ui/Skeleton.jsx";
import Button from "../components/ui/Button.jsx";

const ACTION_FILTERS = [
  { id: "ALL", label: "All Actions", icon: ListChecks },
  { id: "ARCHIVE", label: "Archive (Inbox Zero)", icon: Archive },
  { id: "LABEL", label: "Apply Category Labels", icon: Tag },
  { id: "MARK_READ", label: "Mark as Read", icon: MailCheck },
];

/**
 * Page: CleanCenterPage.jsx
 *
 * Dedicated batch clean-up dashboard enabling deterministic dry-run previews
 * of Gmail mutations before committing changes.
 */
export default function CleanCenterPage() {
  const {
    recommendations,
    loading,
    error,
    refresh,
    approve,
    reject,
    feedback,
    clearFeedback,
  } = useRecommendations("PROPOSED", "ALL");

  const [selectedActionFilter, setSelectedActionFilter] = useState("ALL");
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [dryRunProposals, setDryRunProposals] = useState(null);
  const [isDryRunOpen, setIsDryRunOpen] = useState(false);
  const [isExecutingBatch, setIsExecutingBatch] = useState(false);
  const [batchFeedback, setBatchFeedback] = useState(null);

  // Filter recommendations by selected proposedAction
  const filteredProposals = useMemo(() => {
    if (selectedActionFilter === "ALL") return recommendations;
    return recommendations.filter((r) => r.proposedAction === selectedActionFilter);
  }, [recommendations, selectedActionFilter]);

  // Selected proposals array
  const selectedProposals = useMemo(() => {
    return filteredProposals.filter((r) => selectedIds.has(r.id));
  }, [filteredProposals, selectedIds]);

  // Executable vs Vetoed in selection
  const executableSelectedCount = useMemo(() => {
    return selectedProposals.filter((r) => r.decision !== "DENY").length;
  }, [selectedProposals]);

  // Handle single item selection toggle
  const handleToggleSelect = useCallback((id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  // Handle Select All toggle
  const handleSelectAll = useCallback(() => {
    if (selectedIds.size === filteredProposals.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredProposals.map((r) => r.id)));
    }
  }, [selectedIds.size, filteredProposals]);

  // Open Dry-Run Modal for all selected proposals
  const handleOpenBatchDryRun = useCallback(() => {
    if (selectedProposals.length === 0) return;
    setDryRunProposals(selectedProposals);
    setIsDryRunOpen(true);
  }, [selectedProposals]);

  // Open Dry-Run Modal for a single proposal
  const handleOpenSingleDryRun = useCallback((proposal) => {
    setDryRunProposals([proposal]);
    setIsDryRunOpen(true);
  }, []);

  // Execute batch approvals after dry-run confirmation
  const handleConfirmBatch = useCallback(
    async (proposalsToExecute) => {
      if (!proposalsToExecute || proposalsToExecute.length === 0) return;

      setIsExecutingBatch(true);
      setBatchFeedback(null);

      let successCount = 0;
      let failureCount = 0;
      let firstError = null;

      for (const item of proposalsToExecute) {
        const outcome = await approve(item.id);
        if (outcome?.ok) {
          successCount += 1;
        } else {
          failureCount += 1;
          firstError = firstError || outcome?.error || "Unknown error";
        }
      }

      setIsExecutingBatch(false);
      setIsDryRunOpen(false);
      setSelectedIds(new Set());

      setBatchFeedback({
        type: failureCount === 0 ? "success" : successCount === 0 ? "error" : "warning",
        message:
          failureCount === 0
            ? `${successCount} ${successCount === 1 ? "action" : "actions"} executed in Gmail. Snapshots are in Action History.`
            : `${successCount} executed, ${failureCount} failed. ${firstError}${
                successCount > 0 ? " Snapshots for the executed actions are in Action History." : ""
              }`,
      });
    },
    [approve]
  );

  // Batch reject selected items
  const handleBatchReject = useCallback(async () => {
    if (selectedProposals.length === 0) return;
    setIsExecutingBatch(true);

    for (const item of selectedProposals) {
      try {
        await reject(item.id);
      } catch {
        // Continue with remaining
      }
    }

    setIsExecutingBatch(false);
    setSelectedIds(new Set());
  }, [selectedProposals, reject]);

  return (
    <div className="space-y-8 animate-in fade-in duration-200 pb-24">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl sm:text-3xl text-[var(--text-primary)] tracking-tight ">
            Clean Center
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Review suggested cleanup actions, preview them with a dry run, then approve them in batches.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Link
            to="/triage"
            className="btn-secondary text-xs px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-tertiary)] text-[var(--text-primary)] transition-colors flex items-center gap-1.5 min-h-[44px]"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Review suggestions</span>
          </Link>

          <Button
            variant="secondary"
            onClick={refresh}
            disabled={loading}
            className="text-xs flex items-center gap-2"
            aria-label="Refresh recommendations"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {/* Batch Feedback Notification Toast */}
      {batchFeedback && (
        <div
          role="status"
          className={`p-4 rounded-xl border flex items-center justify-between gap-3 animate-in fade-in ${
            batchFeedback.type === "success"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
              : batchFeedback.type === "error"
              ? "border-red-500/30 bg-red-500/10 text-red-300"
              : "border-amber-500/30 bg-amber-500/10 text-amber-300"
          }`}
        >
          <div className="flex items-center gap-2 text-xs">
            {batchFeedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{batchFeedback.message}</span>
            <Link
              to="/history"
              className="font-bold underline ml-2 hover:text-emerald-200 inline-flex items-center gap-1"
            >
              View in History <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          <button
            type="button"
            onClick={() => setBatchFeedback(null)}
            className="text-emerald-400 hover:text-emerald-200"
            aria-label="Dismiss message"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Single Action Toast (the batch summary replaces per-item messages) */}
      {feedback && !batchFeedback && (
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
            {feedback.type === "success" && (
              <Link
                to="/history"
                className="font-bold underline ml-2 hover:text-emerald-200 inline-flex items-center gap-1"
              >
                View in History <ArrowRight className="w-3 h-3" />
              </Link>
            )}
          </div>
          <button
            type="button"
            onClick={clearFeedback}
            className="hover:opacity-75"
            aria-label="Dismiss notification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Action Filters Bar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] pb-4">
        {ACTION_FILTERS.map((tab) => {
          const Icon = tab.icon;
          const isActive = selectedActionFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSelectedActionFilter(tab.id);
                setSelectedIds(new Set());
              }}
              className={`px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2 transition-colors min-h-[44px] ${
                isActive
                  ? "bg-[var(--accent-primary)] text-white shadow-sm"
                  : "bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] border border-[var(--border-subtle)]"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Select All Bar */}
      {filteredProposals.length > 0 && !loading && (
        <div className="flex items-center justify-between px-4 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-xs text-[var(--text-secondary)]">
          <label className="flex items-center gap-2.5 cursor-pointer select-none font-medium text-[var(--text-primary)] min-h-[44px]">
            <input
              type="checkbox"
              checked={
                filteredProposals.length > 0 &&
                selectedIds.size === filteredProposals.length
              }
              onChange={handleSelectAll}
              className="w-5 h-5 rounded border-[var(--border-subtle)] text-[var(--accent-primary)] focus:ring-[var(--accent-primary)]"
            />
            <span>
              Select All {filteredProposals.length} proposal
              {filteredProposals.length > 1 ? "s" : ""}
            </span>
          </label>

          <span className="font-mono text-xs text-[var(--text-muted)]">
            {selectedIds.size} of {filteredProposals.length} selected
          </span>
        </div>
      )}

      {/* Loading Skeletons */}
      {loading && <SkeletonProposalGrid count={6} />}

      {/* Error Fallback */}
      {!loading && error && (
        <div
          role="alert"
          className="p-6 rounded-2xl border border-red-500/20 bg-red-500/5 text-center space-y-3"
        >
          <AlertCircle className="w-8 h-8 text-red-400 mx-auto" />
          <h3 className="font-display font-semibold text-sm text-[var(--text-primary)]">
            Failed to Load Proposals
          </h3>
          <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto">{error}</p>
          <Button variant="secondary" onClick={refresh} className="text-xs">
            Retry
          </Button>
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && filteredProposals.length === 0 && (
        <div className="panel-raised rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[var(--brass-subtle)] text-[var(--brass)] flex items-center justify-center mx-auto">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="font-display font-semibold text-base text-[var(--text-primary)]">
              No Proposals Pending Cleanup
            </h3>
            <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
              All messages in this view are up to date. New action recommendations will
              automatically populate as incoming emails are triaged.
            </p>
          </div>
          <Link
            to="/history"
            className="btn-secondary inline-flex items-center gap-1.5 text-xs px-4 py-2 rounded-xl"
          >
            <History className="w-3.5 h-3.5" />
            <span>View Action History</span>
          </Link>
        </div>
      )}

      {/* Clean Center Proposal List */}
      {!loading && !error && filteredProposals.length > 0 && (
        <div className="space-y-3">
          {filteredProposals.map((proposal) => {
            const isSelected = selectedIds.has(proposal.id);
            const isVetoed = proposal.decision === "DENY";

            return (
              <div
                key={proposal.id}
                className={`panel-raised rounded-xl border p-4 transition-all duration-150 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                  isSelected
                    ? "border-[var(--accent-primary)] bg-[var(--accent-primary-subtle)]/30 ring-1 ring-[var(--accent-primary)]/50"
                    : isVetoed
                    ? "border-red-500/20 bg-red-500/5 opacity-80"
                    : "border-[var(--border-subtle)] bg-[var(--bg-primary)] hover:border-[var(--border-secondary)]"
                }`}
              >
                {/* Left: Checkbox + Sender + Subject */}
                <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                  <label className="flex items-center justify-center w-11 h-11 -m-2 shrink-0 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => handleToggleSelect(proposal.id)}
                      aria-label={`Select ${proposal.email?.subject || "email"}`}
                      className="w-5 h-5 rounded border-[var(--border-subtle)] text-[var(--accent-primary)] focus:ring-[var(--accent-primary)]"
                    />
                  </label>

                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-display font-semibold text-sm text-[var(--text-primary)] truncate max-w-md">
                        {proposal.email?.subject || "(No Subject)"}
                      </span>

                      {/* Rule 1 Veto Badge */}
                      {isVetoed && (
                        <span className="px-2 py-0.5 rounded text-xs font-mono font-bold border border-red-500/30 bg-red-500/20 text-red-400 shrink-0">
                          Rule 1 Vetoed
                        </span>
                      )}

                      {/* Risk Badge */}
                      <span className="px-2 py-0.5 rounded text-xs font-mono border border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-[var(--text-secondary)] shrink-0">
                        {proposal.riskLevel} Risk
                      </span>
                    </div>

                    <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] truncate">
                      <span>{proposal.email?.sender || proposal.email?.senderName || proposal.email?.from || "Unknown"}</span>
                      <span>•</span>
                      <span className="font-mono text-xs text-[var(--accent-primary)]">
                        {Math.round((proposal.confidence || 0) * 100)}% confidence
                      </span>
                      <span>•</span>
                      <span className="truncate italic max-w-xs">{proposal.reason}</span>
                    </div>
                  </div>
                </div>

                {/* Right: Action Type + Inspect Diff Button */}
                <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                  <span className="px-2.5 py-1 rounded-lg text-xs font-mono font-bold border border-[var(--brass)]/30 bg-[var(--brass-subtle)] text-[var(--brass)]">
                    {proposal.proposedAction}
                  </span>

                  <Button
                    variant="secondary"
                    onClick={() => handleOpenSingleDryRun(proposal)}
                    className="text-xs flex items-center gap-1.5 min-h-[44px]"
                    aria-label={`Inspect dry-run diff for ${proposal.email?.subject || "proposal"}`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Dry run</span>
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Floating Batch Action Bar */}
      <BatchActionBar
        selectedCount={selectedIds.size}
        executableCount={executableSelectedCount}
        onOpenDryRun={handleOpenBatchDryRun}
        onBatchApprove={executableSelectedCount > 0 ? () => handleConfirmBatch(selectedProposals.filter((p) => p.decision !== "DENY")) : null}
        onBatchReject={handleBatchReject}
        onClearSelection={() => setSelectedIds(new Set())}
        isExecuting={isExecutingBatch}
      />

      {/* Dry-Run Impact Inspection Modal */}
      <DryRunModal
        isOpen={isDryRunOpen}
        onClose={() => setIsDryRunOpen(false)}
        proposals={dryRunProposals || []}
        onConfirm={handleConfirmBatch}
        isExecuting={isExecutingBatch}
      />
    </div>
  );
}

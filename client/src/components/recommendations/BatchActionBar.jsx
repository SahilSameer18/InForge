import { Sparkles, Check, X, ShieldCheck } from "lucide-react";
import Button from "../ui/Button.jsx";

/**
 * Component: BatchActionBar.jsx
 *
 * Floating action bar that docks at the bottom of the viewport when one or
 * more proposals are selected in Clean Center or Triage Hub.
 */
export default function BatchActionBar({
  selectedCount = 0,
  executableCount = 0,
  onOpenDryRun,
  onBatchApprove,
  onBatchReject,
  onClearSelection,
  isExecuting = false,
}) {
  if (selectedCount === 0) return null;

  return (
    <div
      role="region"
      aria-label="Batch Actions"
      className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 w-[95%] max-w-2xl animate-in slide-in-from-bottom-6 duration-200"
    >
      <div className="panel-raised rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)]/95 backdrop-blur-md px-5 py-3 shadow-2xl flex flex-wrap items-center justify-between gap-4">
        {/* Selection Badge & Count */}
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-[var(--brass-subtle)] text-[var(--brass)] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div>
            <span className="font-mono text-sm font-bold text-[var(--text-primary)]">
              {selectedCount}
            </span>
            <span className="text-xs text-[var(--text-secondary)] ml-1">
              proposal{selectedCount > 1 ? "s" : ""} selected
            </span>
            {executableCount < selectedCount && (
              <span className="text-[10px] text-red-400 block font-mono">
                ({selectedCount - executableCount} vetoed by Rule 1)
              </span>
            )}
          </div>
        </div>

        {/* Action Triggers */}
        <div className="flex items-center gap-2">
          {/* Deselect All */}
          <Button
            variant="ghost"
            onClick={onClearSelection}
            disabled={isExecuting}
            className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] min-h-[44px]"
          >
            Clear
          </Button>

          {/* Reject Selected */}
          <Button
            variant="secondary"
            onClick={onBatchReject}
            disabled={isExecuting}
            className="btn-secondary stamp-press text-xs flex items-center gap-1.5 min-h-[44px]"
            aria-label="Dismiss all selected proposals"
          >
            <X className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Dismiss</span>
          </Button>

          {/* Dry-Run Impact Inspection Trigger */}
          <Button
            variant="primary"
            onClick={onOpenDryRun}
            disabled={isExecuting}
            className="btn-primary stamp-press text-xs font-medium flex items-center gap-2 min-h-[44px]"
            aria-label="Preview exact mailbox changes with dry-run modal"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            <span>Inspect Dry-Run</span>
          </Button>

          {/* Fast Approve Button */}
          {onBatchApprove && (
            <Button
              variant="primary"
              onClick={onBatchApprove}
              disabled={isExecuting || executableCount === 0}
              className="stamp-press bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium flex items-center gap-1.5 min-h-[44px]"
              aria-label="Approve all eligible proposals directly"
            >
              <Check className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Approve ({executableCount})</span>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

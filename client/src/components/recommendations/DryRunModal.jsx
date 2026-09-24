import { useEffect, useRef, useMemo } from "react";
import {
  X,
  ShieldAlert,
  ShieldCheck,
  ArrowRight,
  Play,
  RotateCcw,
} from "lucide-react";
import Button from "../ui/Button.jsx";
import { calculateDryRunDiff } from "../../utils/dryRunCalculator.js";

/**
 * Component: DryRunModal.jsx
 *
 * Mailbox Impact Inspection Modal.
 * Previews the exact Gmail mutations that will occur before any bulk or single
 * actions are executed.
 */
export default function DryRunModal({
  isOpen,
  onClose,
  proposals = [],
  onConfirm,
  isExecuting = false,
}) {
  const modalRef = useRef(null);
  const confirmBtnRef = useRef(null);

  // Deterministically compute the dry-run diff
  const diff = useMemo(() => calculateDryRunDiff(proposals), [proposals]);

  // Lock background scroll and handle Escape key + focus trap
  useEffect(() => {
    if (!isOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    // Auto-focus the confirmation or cancel button
    if (confirmBtnRef.current) {
      confirmBtnRef.current.focus();
    }

    const handleKeyDown = (e) => {
      if (e.key === "Escape" && !isExecuting) {
        onClose();
        return;
      }

      // Focus trap within modal
      if (e.key === "Tab" && modalRef.current) {
        const focusableElements = modalRef.current.querySelectorAll(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (focusableElements.length === 0) return;

        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        if (e.shiftKey) {
          if (document.activeElement === firstElement) {
            lastElement.focus();
            e.preventDefault();
          }
        } else {
          if (document.activeElement === lastElement) {
            firstElement.focus();
            e.preventDefault();
          }
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose, isExecuting]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 animate-in fade-in duration-200"
      aria-labelledby="dry-run-title"
      aria-describedby="dry-run-description"
      role="dialog"
      aria-modal="true"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-sm transition-opacity"
        onClick={!isExecuting ? onClose : undefined}
        aria-hidden="true"
      />

      {/* Modal Surface */}
      <div
        ref={modalRef}
        className="relative w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] shadow-2xl overflow-hidden z-10"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)] shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[var(--brass-subtle)] text-[var(--brass)] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="dry-run-title"
                className="font-display font-semibold text-lg text-[var(--text-primary)]"
              >
                Mailbox Impact Simulation (Dry-Run)
              </h2>
              <p id="dry-run-description" className="text-xs text-[var(--text-muted)]">
                Deterministic preview of Gmail label additions and removals before execution.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isExecuting}
            aria-label="Close dry-run inspection"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] transition-colors disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body - Scrollable */}
        <div className="p-6 overflow-y-auto space-y-6">
          {/* Summary Metric Badges */}
          <div className="grid grid-cols-3 gap-3">
            <div className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] flex flex-col items-center justify-center text-center">
              <span className="font-mono text-2xl font-bold text-[var(--text-primary)]">
                {diff.totalSelected}
              </span>
              <span className="text-xs text-[var(--text-muted)] font-medium">Selected</span>
            </div>

            <div className="p-3 rounded-xl border border-[var(--accent-primary)]/20 bg-[var(--accent-primary-subtle)] flex flex-col items-center justify-center text-center">
              <span className="font-mono text-2xl font-bold text-[var(--accent-primary)]">
                {diff.executableCount}
              </span>
              <span className="text-xs text-[var(--accent-primary)] font-medium">Executable</span>
            </div>

            <div
              className={`p-3 rounded-xl border flex flex-col items-center justify-center text-center ${
                diff.vetoedCount > 0
                  ? "border-red-500/30 bg-red-500/10"
                  : "border-[var(--border-subtle)] bg-[var(--bg-secondary)]"
              }`}
            >
              <span
                className={`font-mono text-2xl font-bold ${
                  diff.vetoedCount > 0 ? "text-red-400" : "text-[var(--text-muted)]"
                }`}
              >
                {diff.vetoedCount}
              </span>
              <span
                className={`text-xs font-medium ${
                  diff.vetoedCount > 0 ? "text-red-400" : "text-[var(--text-muted)]"
                }`}
              >
                Rule 1 Vetoed
              </span>
            </div>
          </div>

          {/* Safety Rule 1 Invariant Warning (if any vetoed) */}
          {diff.hasVetoedItems && (
            <div
              className="p-4 rounded-xl border border-red-500/30 bg-red-500/10 flex items-start gap-3"
              role="alert"
            >
              <ShieldAlert className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
              <div className="text-xs space-y-1">
                <span className="font-semibold text-red-300 block">
                  Rule 1 Invariant Active: {diff.vetoedCount} Email(s) Immune to Automated Actions
                </span>
                <p className="text-red-300/80 leading-relaxed">
                  These emails contain critical security alerts, banking notifications, or 2FA codes.
                  The Safety Engine has vetoed execution (`DENY`). They will be safely skipped.
                </p>
              </div>
            </div>
          )}

          {/* Aggregated Label Diff Callout */}
          <div className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] space-y-3">
            <h3 className="font-display font-medium text-xs text-[var(--text-secondary)] uppercase tracking-wider">
              Calculated Net Label Changes
            </h3>

            <div className="flex flex-wrap gap-2">
              {Object.keys(diff.labelsToRemoveSummary).length === 0 &&
                Object.keys(diff.labelsToAddSummary).length === 0 && (
                  <span className="text-xs text-[var(--text-muted)] italic">
                    No label mutations planned (items are either vetoed or require no change).
                  </span>
                )}

              {Object.entries(diff.labelsToRemoveSummary).map(([label, count]) => (
                <span
                  key={`rem-${label}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-mono font-medium border border-rose-500/30 bg-rose-500/10 text-rose-400"
                >
                  <span>- Remove:</span>
                  <span className="font-bold underline">{label}</span>
                  <span className="opacity-70">({count})</span>
                </span>
              ))}

              {Object.entries(diff.labelsToAddSummary).map(([label, count]) => (
                <span
                  key={`add-${label}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-mono font-medium border border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                >
                  <span>+ Add:</span>
                  <span className="font-bold underline">{label}</span>
                  <span className="opacity-70">({count})</span>
                </span>
              ))}
            </div>
          </div>

          {/* Itemized Diff Breakdown */}
          <div className="space-y-2">
            <h3 className="font-display font-medium text-xs text-[var(--text-secondary)] uppercase tracking-wider">
              Itemized Proposal Diff ({diff.items.length})
            </h3>

            <div className="max-h-60 overflow-y-auto space-y-2 pr-1 border border-[var(--border-subtle)] rounded-xl p-2 bg-[var(--bg-secondary)]/50">
              {diff.items.map((item) => (
                <div
                  key={item.id}
                  className={`p-3 rounded-lg border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                    item.isVetoed
                      ? "border-red-500/20 bg-red-500/5 opacity-75"
                      : "border-[var(--border-subtle)] bg-[var(--bg-primary)]"
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-[var(--text-primary)] truncate max-w-xs">
                        {item.subject}
                      </span>
                      {item.isVetoed && (
                        <span className="px-1.5 py-0.5 text-[10px] font-mono font-bold rounded bg-red-500/20 text-red-400 shrink-0">
                          DENY (Immune)
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-[var(--text-muted)] truncate block">
                      {item.from}
                    </span>
                  </div>

                  {/* Proposed Change Visualizer */}
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                      {item.proposedAction}
                    </span>

                    <ArrowRight className="w-3.5 h-3.5 text-[var(--text-muted)]" />

                    <div className="flex items-center gap-1">
                      {item.isVetoed ? (
                        <span className="font-mono text-[10px] text-red-400">No modification</span>
                      ) : (
                        <>
                          {item.removeLabels.map((lbl) => (
                            <span
                              key={lbl}
                              className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-rose-500/10 text-rose-400 border border-rose-500/20"
                            >
                              -{lbl}
                            </span>
                          ))}
                          {item.addLabels.map((lbl) => (
                            <span
                              key={lbl}
                              className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                            >
                              +{lbl}
                            </span>
                          ))}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-[var(--border-subtle)] bg-[var(--bg-secondary)] shrink-0">
          <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
            <RotateCcw className="w-3.5 h-3.5" />
            <span>All executed actions are 100% reversible in Action History.</span>
          </div>

          <div className="flex items-center gap-3">
            <Button
              variant="secondary"
              onClick={onClose}
              disabled={isExecuting}
              className="text-xs"
            >
              Cancel
            </Button>

            <Button
              ref={confirmBtnRef}
              variant="primary"
              disabled={diff.executableCount === 0 || isExecuting}
              onClick={() => onConfirm(diff.items.filter((i) => !i.isVetoed))}
              className="btn-primary stamp-press text-xs font-medium flex items-center gap-2 min-h-[44px]"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>
                {isExecuting
                  ? "Executing Batch..."
                  : `Confirm & Execute (${diff.executableCount})`}
              </span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

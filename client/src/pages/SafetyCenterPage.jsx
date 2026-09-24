import {
  ShieldCheck,
  Lock,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  X,
  Sliders,
} from "lucide-react";
import { useSafety } from "../hooks/useSafety.js";
import PolicyToggleCard from "../components/safety/PolicyToggleCard.jsx";
import { Skeleton } from "../components/ui/Skeleton.jsx";
import Button from "../components/ui/Button.jsx";

/**
 * Page: SafetyCenterPage.jsx (Subphase 2.7)
 *
 * Dedicated control plane for configuring protected categories, confidence
 * gating thresholds, and allowed action mutations while preserving Rule 1/Rule 2
 * deterministic invariants.
 */
export default function SafetyCenterPage() {
  const {
    policies,
    loading,
    savingCategory,
    error,
    feedback,
    updatePolicy,
    refreshPolicies,
    clearFeedback,
  } = useSafety();

  return (
    <div className="space-y-8 animate-in fade-in duration-200 pb-20">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs text-[var(--brass)] font-semibold uppercase tracking-wider">
              Deterministic Safety Engine
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-medium border border-[var(--brass)]/30 bg-[var(--brass-subtle)] text-[var(--brass)]">
              Subphase 2.7
            </span>
          </div>
          <h1 className="font-display font-bold text-2xl sm:text-3xl text-[var(--text-primary)] tracking-tight mt-1">
            Safety Center & Policy Management
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Configure protected categories, confidence thresholds, and action boundaries.
          </p>
        </div>

        <Button
          variant="secondary"
          onClick={refreshPolicies}
          disabled={loading}
          className="text-xs flex items-center gap-2 self-start sm:self-auto min-h-[44px]"
          aria-label="Refresh safety policies"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh Policies</span>
        </Button>
      </div>

      {/* Real-Time Action Feedback Toast */}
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
            aria-label="Dismiss notification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Invariants Core Banner */}
      <div className="panel-raised rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[var(--brass-subtle)] text-[var(--brass)] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div>
            <h2 className="font-display font-semibold text-sm text-[var(--text-primary)]">
              The Three Core Invariants
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Architectural rules hardcoded into the backend engine that AI models cannot override.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
          {/* Invariant 1 */}
          <div className="p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-bold text-[var(--brass)]">Rule 1</span>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--brass-subtle)] text-[var(--brass)] font-semibold">
                IMMUNITY
              </span>
            </div>
            <h3 className="font-display font-semibold text-xs text-[var(--text-primary)]">
              Category Protection Shield
            </h3>
            <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
              Protected emails (banking, 2FA, legal) are immune to automated archival or deletion.
            </p>
          </div>

          {/* Invariant 2 */}
          <div className="p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-bold text-red-400">Rule 2</span>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-red-500/10 text-red-400 font-semibold">
                FORBIDDEN
              </span>
            </div>
            <h3 className="font-display font-semibold text-xs text-[var(--text-primary)] flex items-center gap-1">
              <span>TRASH Prohibition</span>
              <Lock className="w-3 h-3 text-red-400" />
            </h3>
            <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
              Permanent message deletion is strictly refused by the backend API and cannot be enabled.
            </p>
          </div>

          {/* Invariant 3 */}
          <div className="p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-bold text-[var(--accent-primary)]">Rule 3</span>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--accent-primary-subtle)] text-[var(--accent-primary)] font-semibold">
                FAIL-CLOSED
              </span>
            </div>
            <h3 className="font-display font-semibold text-xs text-[var(--text-primary)]">
              CRITICAL Risk Veto
            </h3>
            <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
              Any email evaluated with a CRITICAL risk level immediately receives a <code className="font-mono text-[10px]">DENY</code> veto.
            </p>
          </div>
        </div>
      </div>

      {/* Loading Skeletons */}
      {loading && (
        <div className="grid grid-cols-1 gap-5">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="panel-raised p-6 rounded-2xl border border-[var(--border-subtle)] space-y-4"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Skeleton variant="circular" className="w-10 h-10" />
                  <div className="space-y-1.5">
                    <Skeleton className="h-4 w-36" />
                    <Skeleton className="h-3 w-64" />
                  </div>
                </div>
                <Skeleton className="h-6 w-11 rounded-full" />
              </div>
              <Skeleton className="h-10 w-full rounded-xl" />
              <Skeleton className="h-20 w-full rounded-xl" />
            </div>
          ))}
        </div>
      )}

      {/* Error State */}
      {!loading && error && (
        <div
          role="alert"
          className="p-6 rounded-2xl border border-red-500/20 bg-red-500/5 text-center space-y-3"
        >
          <AlertCircle className="w-8 h-8 text-red-400 mx-auto" />
          <h3 className="font-display font-semibold text-sm text-[var(--text-primary)]">
            Failed to Load Safety Policies
          </h3>
          <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto">{error}</p>
          <Button variant="secondary" onClick={refreshPolicies} className="text-xs">
            Retry
          </Button>
        </div>
      )}

      {/* Policies List */}
      {!loading && !error && policies.length > 0 && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-semibold text-base text-[var(--text-primary)] flex items-center gap-2">
              <Sliders className="w-4 h-4 text-[var(--brass)]" />
              <span>Category Policies ({policies.length})</span>
            </h2>
            <span className="text-xs text-[var(--text-muted)]">
              Changes save automatically with optimistic validation
            </span>
          </div>

          <div className="grid grid-cols-1 gap-6">
            {policies.map((policy) => (
              <PolicyToggleCard
                key={policy.id || policy.category}
                policy={policy}
                onUpdate={(updates) => updatePolicy(policy.category, updates)}
                isSaving={savingCategory === policy.category}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

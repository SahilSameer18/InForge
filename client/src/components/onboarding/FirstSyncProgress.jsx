import { Flame, ShieldCheck, Database, RefreshCw, CheckCircle2 } from "lucide-react";
import { useSync } from "../../hooks/useSync.js";

/**
 * FirstSyncProgress Component.
 * Displayed during initial account onboarding when 0 emails exist in the database
 * and the delta sync engine is actively ingesting the initial message backfill.
 * Features calm progress feedback, security invariant badges, and automated status transition.
 */
export default function FirstSyncProgress({ onRefresh }) {
  const { isSyncing } = useSync();

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Initial mailbox sync in progress"
      className="panel p-8 sm:p-12 max-w-2xl mx-auto rounded-2xl border border-[var(--border-subtle)] shadow-sm space-y-8"
    >
      {/* Visual Indicator Hero */}
      <div className="flex flex-col items-center text-center space-y-4">
        <div className="relative">
          <div className="w-16 h-16 rounded-2xl bg-[var(--accent-primary-subtle)] text-[var(--accent-primary)] flex items-center justify-center border border-[var(--accent-primary)]/30 shadow-sm">
            <Flame className="w-8 h-8 animate-pulse" />
          </div>
          <span className="absolute -bottom-1 -right-1 flex h-4 w-4">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[var(--accent-primary)] opacity-75"></span>
            <span className="relative inline-flex rounded-full h-4 w-4 bg-[var(--accent-primary)]"></span>
          </span>
        </div>

        <div className="space-y-2">
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[var(--text-primary)] tracking-tight">
            Forging Your Mailbox Security Index
          </h2>
          <p className="font-body text-xs sm:text-sm text-[var(--text-secondary)] max-w-lg leading-relaxed">
            InForge is ingesting your initial Gmail headers and running them through Tier-1
            deterministic safety classifiers. This takes only a few seconds.
          </p>
        </div>
      </div>

      {/* 3-Step Live Onboarding Pipeline */}
      <div className="space-y-3 bg-[var(--bg-secondary)]/50 p-5 rounded-xl border border-[var(--border-subtle)]">
        {/* Step 1: Encrypted Session */}
        <div className="flex items-center gap-3.5 text-xs">
          <div className="w-6 h-6 rounded-full bg-[var(--steel-subtle)] text-[var(--steel)] flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <div className="flex-1 min-w-0">
            <span className="font-medium text-[var(--text-primary)]">Google OAuth 2.0 Handshake</span>
            <p className="text-[11px] text-[var(--text-muted)] font-mono">
              Least-privilege gmail.readonly tokens encrypted with AES-256-GCM
            </p>
          </div>
          <span className="font-mono text-[10px] text-[var(--steel)] uppercase font-semibold">Done</span>
        </div>

        {/* Step 2: Delta Sync Backfill */}
        <div className="flex items-center gap-3.5 text-xs">
          <div className="w-6 h-6 rounded-full bg-[var(--accent-primary-subtle)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          </div>
          <div className="flex-1 min-w-0">
            <span className="font-medium text-[var(--text-primary)]">Header Backfill Stream</span>
            <p className="text-[11px] text-[var(--text-muted)] font-mono">
              {isSyncing ? "Ingesting initial 250 message headers from Gmail..." : "Synchronizing stream..."}
            </p>
          </div>
          <span className="font-mono text-[10px] text-[var(--accent-primary)] uppercase font-semibold">Active</span>
        </div>

        {/* Step 3: Rule 1 Classification */}
        <div className="flex items-center gap-3.5 text-xs opacity-75">
          <div className="w-6 h-6 rounded-full bg-[var(--bg-secondary)] text-[var(--text-muted)] flex items-center justify-center shrink-0 border border-[var(--border-subtle)]">
            <ShieldCheck className="w-3.5 h-3.5" />
          </div>
          <div className="flex-1 min-w-0">
            <span className="font-medium text-[var(--text-primary)]">Tier-1 Deterministic Classification</span>
            <p className="text-[11px] text-[var(--text-muted)] font-mono">
              Precedence tagging: Protected, Receipts, Newsletters, Personal
            </p>
          </div>
          <span className="font-mono text-[10px] text-[var(--text-muted)] uppercase">Queued</span>
        </div>
      </div>

      {/* Security Architecture Invariant Badges */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
        <div className="p-3.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] flex items-start gap-3">
          <Database className="w-4 h-4 text-[var(--steel)] shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="text-xs font-medium text-[var(--text-primary)]">Zero-Persistence Body Architecture</div>
            <div className="text-[11px] text-[var(--text-secondary)]">Email bodies are never written to database tables.</div>
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] flex items-start gap-3">
          <ShieldCheck className="w-4 h-4 text-[var(--accent-primary)] shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="text-xs font-medium text-[var(--text-primary)]">Rule 1 Invariant Guarantee</div>
            <div className="text-[11px] text-[var(--text-secondary)]">Financial, security, & legal alerts are protected unconditionally.</div>
          </div>
        </div>
      </div>

      {/* Refresh Trigger */}
      {onRefresh && (
        <div className="flex justify-center pt-2">
          <button
            type="button"
            onClick={onRefresh}
            className="touch-target stamp-press inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-secondary)] border border-[var(--border-subtle)] transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Check Mailbox Status</span>
          </button>
        </div>
      )}
    </div>
  );
}

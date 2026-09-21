import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";

export default function SafetyPage() {
  return (
    <div className="max-w-4xl mx-auto space-y-8">
      {/* Page Header */}
      <div className="pb-4 border-b border-[var(--border-subtle)] space-y-1">
        <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded text-[11px] font-mono bg-[var(--steel-subtle)] text-[var(--steel)]">
          <span>DETERMINISTIC BOUNDARIES</span>
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[var(--text-primary)] tracking-tight">
          Safety Engine Policies & Invariants
        </h1>
        <p className="font-body text-xs sm:text-sm text-[var(--text-secondary)]">
          Hardcoded boundary rules that AI models cannot bypass or override under any circumstance.
        </p>
      </div>

      {/* Active Rules Grid */}
      <div className="space-y-4">
        <h2 className="font-display font-semibold text-sm text-[var(--text-primary)] uppercase tracking-wider">
          Active Invariants (Core Engine v1.0)
        </h2>

        {/* Rule 1 */}
        <div className="panel-raised p-5 sm:p-6 rounded-2xl border border-[var(--border-subtle)] flex items-start gap-4">
          <div className="w-10 h-10 rounded-xl bg-[var(--steel-subtle)] text-[var(--steel)] border border-[var(--border-subtle)] flex items-center justify-center font-mono font-bold text-xs shrink-0 mt-0.5">
            01
          </div>
          <div className="space-y-1.5 flex-1">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold text-sm text-[var(--text-primary)]">
                Rule 1 — Absolute Category Shield
              </h3>
              <span className="px-2 py-0.5 rounded bg-[var(--steel-subtle)] text-[var(--steel)] font-mono text-[10.5px] font-semibold">
                ACTIVE & LOCKED
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Banking notices, financial statements, 2FA authentication codes, and legal communications are sealed under Rule 1. AI models cannot propose archival, deletion, or modification for emails in this category.
            </p>
          </div>
        </div>

        {/* Rule 2 */}
        <div className="panel-raised p-5 sm:p-6 rounded-2xl border border-[var(--border-subtle)] flex items-start gap-4">
          <div className="w-10 h-10 rounded-xl bg-[var(--steel-subtle)] text-[var(--steel)] border border-[var(--border-subtle)] flex items-center justify-center font-mono font-bold text-xs shrink-0 mt-0.5">
            02
          </div>
          <div className="space-y-1.5 flex-1">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold text-sm text-[var(--text-primary)]">
                Rule 2 — Confidence Threshold (&gt;= 0.90)
              </h3>
              <span className="px-2 py-0.5 rounded bg-[var(--steel-subtle)] text-[var(--steel)] font-mono text-[10.5px] font-semibold">
                ENFORCED
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Any AI proposal with model confidence below 0.90 is automatically downgraded to <code className="font-mono text-[11px] px-1 py-0.5 rounded bg-[var(--bg-secondary)]">REQUIRE_APPROVAL</code>, preventing autonomous action on ambiguous emails.
            </p>
          </div>
        </div>

        {/* Rule 3 */}
        <div className="panel-raised p-5 sm:p-6 rounded-2xl border border-[var(--border-subtle)] flex items-start gap-4">
          <div className="w-10 h-10 rounded-xl bg-[var(--rust-subtle)] text-[var(--rust)] border border-[var(--rust)]/20 flex items-center justify-center font-mono font-bold text-xs shrink-0 mt-0.5">
            03
          </div>
          <div className="space-y-1.5 flex-1">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold text-sm text-[var(--text-primary)]">
                Rule 3 — CRITICAL Risk Veto
              </h3>
              <span className="px-2 py-0.5 rounded bg-[var(--rust-subtle)] text-[var(--rust)] font-mono text-[10.5px] font-semibold">
                FAIL-CLOSED
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Any message classified with a CRITICAL risk posture is permanently blocked from automated processing (<code className="font-mono text-[11px] px-1 py-0.5 rounded bg-[var(--bg-secondary)]">DENY</code>) and left in your primary inbox.
            </p>
          </div>
        </div>
      </div>

      {/* Footer link to How It Works */}
      <div className="pt-2 flex items-center justify-between text-xs text-[var(--text-muted)] border-t border-[var(--border-subtle)]">
        <Link to="/how-it-works" className="hover:text-[var(--text-primary)] font-mono flex items-center gap-1.5 transition-colors">
          <span>Explore Detailed Safety Architecture</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
        <span className="font-mono">InForge Safety Matrix v1.0</span>
      </div>
    </div>
  );
}

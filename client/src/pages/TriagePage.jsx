import { ShieldAlert, CheckCircle2, Clock, ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import Button from "../components/ui/Button.jsx";

export default function TriagePage() {
  return (
    <div className="max-w-4xl mx-auto space-y-8">
      {/* Page Header */}
      <div className="pb-4 border-b border-[var(--border-subtle)] space-y-1">
        <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded text-[11px] font-mono bg-[var(--accent-primary-subtle)] text-[var(--accent-primary)]">
          <span>PHASE 2 ROADMAP</span>
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[var(--text-primary)] tracking-tight">
          Action Proposal Triage
        </h1>
        <p className="font-body text-xs sm:text-sm text-[var(--text-secondary)]">
          Human-in-the-loop review queue for AI-proposed actions requiring deterministic confirmation.
        </p>
      </div>

      {/* Main Status & Queue Empty Card */}
      <div className="panel-raised p-8 rounded-2xl border border-[var(--border-subtle)] text-center space-y-5">
        <div className="btn-notch w-12 h-12 bg-[var(--steel-subtle)] text-[var(--steel)] flex items-center justify-center mx-auto border border-[var(--border-subtle)]">
          <ShieldAlert className="w-6 h-6" />
        </div>

        <div className="space-y-1 max-w-md mx-auto">
          <h2 className="font-display font-semibold text-lg text-[var(--text-primary)]">
            No Actions Requiring Approval
          </h2>
          <p className="font-body text-xs text-[var(--text-secondary)] leading-relaxed">
            All current emails in your stream are categorized under deterministic rules. The Gemini AI structured output worker will generate action proposals here in Phase 2.
          </p>
        </div>

        <div className="pt-2">
          <Link to="/inbox">
            <Button variant="secondary" size="sm" className="gap-2">
              <span>View Mailbox Stream</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </Link>
        </div>
      </div>

      {/* Upcoming Module Specifications */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
        <div className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 space-y-2">
          <div className="flex items-center gap-2 text-xs font-mono font-semibold text-[var(--text-primary)]">
            <Clock className="w-3.5 h-3.5 text-[var(--steel)]" />
            <span>AI Proposals (2.1)</span>
          </div>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Gemini structured outputs suggest bulk archive and labeling proposals with confidence ratings.
          </p>
        </div>

        <div className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 space-y-2">
          <div className="flex items-center gap-2 text-xs font-mono font-semibold text-[var(--text-primary)]">
            <ShieldAlert className="w-3.5 h-3.5 text-[var(--steel)]" />
            <span>Safety Gate (2.2)</span>
          </div>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Deterministic rule engine verifies confidence &gt;= 0.90 and checks critical risk postures before queuing.
          </p>
        </div>

        <div className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 space-y-2">
          <div className="flex items-center gap-2 text-xs font-mono font-semibold text-[var(--text-primary)]">
            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--steel)]" />
            <span>1-Click Approval</span>
          </div>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Batch-approve or veto suggested moves with real-time audit event generation.
          </p>
        </div>
      </div>
    </div>
  );
}

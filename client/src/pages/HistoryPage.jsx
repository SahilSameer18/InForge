import { History, ShieldCheck, FileText, ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import Button from "../components/ui/Button.jsx";

export default function HistoryPage() {
  return (
    <div className="max-w-4xl mx-auto space-y-8">
      {/* Page Header */}
      <div className="pb-4 border-b border-[var(--border-subtle)] space-y-1">
        <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded text-[11px] font-mono bg-[var(--steel-subtle)] text-[var(--steel)]">
          <span>IMMUTABLE AUDIT LEDGER</span>
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[var(--text-primary)] tracking-tight">
          Audit History & Execution Logs
        </h1>
        <p className="font-body text-xs sm:text-sm text-[var(--text-secondary)]">
          Cryptographic ledger tracking all deterministic evaluations, risk vetoes, and user approvals.
        </p>
      </div>

      {/* Main Status Card */}
      <div className="panel-raised p-8 rounded-2xl border border-[var(--border-subtle)] text-center space-y-5">
        <div className="btn-notch w-12 h-12 bg-[var(--steel-subtle)] text-[var(--steel)] flex items-center justify-center mx-auto border border-[var(--border-subtle)]">
          <History className="w-6 h-6" />
        </div>

        <div className="space-y-1 max-w-md mx-auto">
          <h2 className="font-display font-semibold text-lg text-[var(--text-primary)]">
            Zero Mailbox Mutations Executed
          </h2>
          <p className="font-body text-xs text-[var(--text-secondary)] leading-relaxed">
            InForge is operating strictly under <code className="font-mono text-[11px] px-1 py-0.5 rounded bg-[var(--bg-secondary)]">gmail.readonly</code>. No automated write, delete, or label mutation events have been executed on your Gmail account.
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

      {/* Audit Schema Specification */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
        <div className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 space-y-2">
          <div className="flex items-center gap-2 text-xs font-mono font-semibold text-[var(--text-primary)]">
            <ShieldCheck className="w-3.5 h-3.5 text-[var(--steel)]" />
            <span>Rule 1 Blocks</span>
          </div>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Immediate fail-closed logs whenever any candidate action is blocked by financial or security rules.
          </p>
        </div>

        <div className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 space-y-2">
          <div className="flex items-center gap-2 text-xs font-mono font-semibold text-[var(--text-primary)]">
            <FileText className="w-3.5 h-3.5 text-[var(--steel)]" />
            <span>Inference Provenance</span>
          </div>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Exact model versions, prompt hashes, and confidence scores recorded for all AI classifications.
          </p>
        </div>

        <div className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 space-y-2">
          <div className="flex items-center gap-2 text-xs font-mono font-semibold text-[var(--text-primary)]">
            <History className="w-3.5 h-3.5 text-[var(--steel)]" />
            <span>Sync Cursors</span>
          </div>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Cryptographic Gmail historyId checkpoints showing exact timestamp and delta coverage.
          </p>
        </div>
      </div>
    </div>
  );
}

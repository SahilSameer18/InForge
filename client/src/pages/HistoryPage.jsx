import { History } from "lucide-react";

export default function HistoryPage() {
  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-[var(--border-subtle)]">
        <h2 className="font-display text-2xl font-semibold text-[var(--text-primary)]">
          Audit History
        </h2>
        <p className="font-body text-sm text-[var(--text-secondary)]">
          Immutable ledger of all policy evaluations and safety decisions.
        </p>
      </div>

      <div className="panel p-8 text-center space-y-3 border border-[var(--border-subtle)]">
        <History className="w-8 h-8 text-[var(--steel)] mx-auto" />
        <p className="font-medium text-sm text-[var(--text-primary)]">Immutable Audit Trail Active</p>
        <p className="text-xs text-[var(--text-muted)]">
          Every action taken by InForge is recorded with full cryptographic provenance.
        </p>
      </div>
    </div>
  );
}

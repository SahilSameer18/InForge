import { Sliders } from "lucide-react";

export default function SafetyPage() {
  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-[var(--border-subtle)]">
        <h2 className="font-display text-2xl font-semibold text-[var(--text-primary)]">
          Safety Policies
        </h2>
        <p className="font-body text-sm text-[var(--text-secondary)]">
          Deterministic boundaries that AI cannot cross without human approval.
        </p>
      </div>

      <div className="panel p-8 text-center space-y-3 border border-[var(--border-subtle)]">
        <Sliders className="w-8 h-8 text-[var(--brass)] mx-auto" />
        <p className="font-medium text-sm text-[var(--text-primary)]">Deterministic Invariants Enforced</p>
        <p className="text-xs text-[var(--text-muted)]">
          Receipts and protected communications are shielded from automatic deletion or unauthorized modification.
        </p>
      </div>
    </div>
  );
}




import { ShieldAlert } from "lucide-react";

export default function TriagePage() {
  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-[var(--border-subtle)]">
        <h2 className="font-display text-2xl font-semibold text-[var(--text-primary)]">
          Safety Triage
        </h2>
        <p className="font-body text-sm text-[var(--text-secondary)]">
          Review pending action proposals requiring human confirmation.
        </p>
      </div>

      <div className="panel p-8 text-center space-y-3 border border-[var(--border-subtle)]">
        <ShieldAlert className="w-8 h-8 text-[var(--ember)] mx-auto" />
        <p className="font-medium text-sm text-[var(--text-primary)]">No Pending Proposals</p>
        <p className="text-xs text-[var(--text-muted)]">
          All high-risk actions are guarded by deterministic safety policies.
        </p>
      </div>
    </div>
  );
}

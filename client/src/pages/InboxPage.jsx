import { Inbox, ShieldAlert, CheckCircle2 } from "lucide-react";
import { useAuth } from "../hooks/useAuth.js";

export default function InboxPage() {
  const { user } = useAuth();

  return (
    <div className="space-y-6">
      {/* Shell Header Info */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[var(--text-primary)]">
            Mailbox Triage
          </h2>
          <p className="font-body text-sm text-[var(--text-secondary)]">
            Protected messages and automated categorization for {user?.email || "active account"}.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono bg-[var(--steel-subtle)] text-[var(--steel)] border border-[var(--border-subtle)]">
            <ShieldAlert className="w-3.5 h-3.5" />
            Safety Guards Active
          </span>
        </div>
      </div>

      {/* Placeholder Grid Viewport (Ready for Subphase 1.11 Reflow) */}
      <div className="panel p-8 text-center space-y-4 border border-[var(--border-subtle)]">
        <div className="w-12 h-12 rounded-full bg-[var(--bg-secondary)] flex items-center justify-center mx-auto text-[var(--ember)]">
          <Inbox className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h3 className="font-display font-medium text-base text-[var(--text-primary)]">
            Inbox Ready for Subphase 1.11 Grid
          </h3>
          <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto">
            Container queries (@container), responsive row reflow, and zero-CLS skeleton loaders will render here.
          </p>
        </div>
        <div className="pt-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono bg-[var(--bg-secondary)] text-[var(--text-secondary)]">
            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--steel)]" />
            Authenticated Shell Mounted
          </span>
        </div>
      </div>
    </div>
  );
}

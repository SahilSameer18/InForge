import { Settings } from "lucide-react";

export default function SettingsPage() {
  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-[var(--border-subtle)]">
        <h2 className="font-display text-2xl font-semibold text-[var(--text-primary)]">
          Account Settings
        </h2>
        <p className="font-body text-sm text-[var(--text-secondary)]">
          Manage connected Gmail accounts, sync schedules, and API access.
        </p>
      </div>

      <div className="panel p-8 text-center space-y-3 border border-[var(--border-subtle)]">
        <Settings className="w-8 h-8 text-[var(--text-secondary)] mx-auto" />
        <p className="font-medium text-sm text-[var(--text-primary)]">Connected Mailbox Configuration</p>
        <p className="text-xs text-[var(--text-muted)]">
          Least-privilege Gmail scopes active (gmail.readonly).
        </p>
      </div>
    </div>
  );
}

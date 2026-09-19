/**
 * SyncIndicator component showing mailbox synchronization status.
 *
 * Status states:
 * - 'idle' | 'safe': connected, up to date (.status-dot--safe)
 * - 'syncing' | 'pending': currently synchronizing (.status-dot--pending)
 * - 'error' | 'denied': sync error or disconnected (.status-dot--denied)
 */
export default function SyncIndicator({ status = "idle", label = null, className = "" }) {
  let dotClass = "status-dot--safe";
  let displayLabel = label || "Mailbox Synchronized";

  if (status === "syncing" || status === "pending") {
    dotClass = "status-dot--pending";
    displayLabel = label || "Syncing Mailbox...";
  } else if (status === "error" || status === "denied" || status === "disconnected") {
    dotClass = "status-dot--denied";
    displayLabel = label || "Sync Interrupted";
  }

  return (
    <div
      className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-full text-xs font-mono bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[var(--text-secondary)] ${className}`}
      role="status"
      aria-live="polite"
    >
      <span className={`status-dot ${dotClass}`} />
      <span className="truncate max-w-[140px] sm:max-w-none">{displayLabel}</span>
    </div>
  );
}

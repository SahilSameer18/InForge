import {
  Archive,
  Tag,
  MailCheck,
  RotateCcw,
  CheckCircle2,
  Clock,
  History,
} from "lucide-react";
import Button from "../ui/Button.jsx";

const ACTION_CONFIG = {
  ARCHIVE: {
    label: "Archived",
    icon: Archive,
    color: "bg-[var(--brass-subtle)] text-[var(--brass)] border-[var(--brass)]/30",
  },
  LABEL: {
    label: "Labeled",
    icon: Tag,
    color: "bg-[var(--accent-primary-subtle)] text-[var(--accent-primary)] border-[var(--accent-primary)]/30",
  },
  MARK_READ: {
    label: "Marked Read",
    icon: MailCheck,
    color: "bg-blue-500/10 text-blue-400 border-blue-500/30",
  },
};

/**
 * Component: AuditTimelineItem.jsx
 *
 * Renders an immutable action ledger entry with before-state snapshot
 * and 1-click Undo rollback button.
 */
export default function AuditTimelineItem({
  log,
  onUndo,
  isUndoing = false,
}) {
  const config = ACTION_CONFIG[log.actionType] || {
    label: log.actionType,
    icon: History,
    color: "bg-[var(--steel-subtle)] text-[var(--steel)] border-[var(--border-subtle)]",
  };

  const Icon = config.icon;
  const isReverted = Boolean(log.reverted);

  // Format timestamp
  const executedDate = new Date(log.executedAt);
  const formattedTime = executedDate.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

  const previousLabels = Array.isArray(log.previousState?.labels)
    ? log.previousState.labels
    : [];

  return (
    <div
      className={`panel-raised rounded-2xl border p-5 sm:p-6 transition-all duration-200 flex flex-col sm:flex-row sm:items-center justify-between gap-5 ${
        isReverted
          ? "border-[var(--border-subtle)]/60 bg-[var(--bg-secondary)]/40 opacity-75"
          : "border-[var(--border-subtle)] bg-[var(--bg-primary)] shadow-sm hover:border-[var(--border-secondary)]"
      }`}
    >
      {/* Left: Action Icon + Details + Before-State Snapshot */}
      <div className="flex items-start gap-4 min-w-0 flex-1">
        <div
          className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 border ${config.color}`}
        >
          <Icon className="w-5 h-5" />
        </div>

        <div className="space-y-1.5 min-w-0 flex-1">
          {/* Header Row: Action Label + Reverted / Executed Status Badge */}
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="font-display font-semibold text-sm sm:text-base text-[var(--text-primary)]">
              {config.label}
            </span>

            {isReverted ? (
              <span className="inline-flex items-center gap-1 font-mono text-[10.5px] font-semibold px-2 py-0.5 rounded border border-amber-500/30 bg-amber-500/10 text-amber-400">
                <RotateCcw className="w-3 h-3" />
                <span>Reverted</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 font-mono text-[10.5px] font-semibold px-2 py-0.5 rounded border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
                <CheckCircle2 className="w-3 h-3" />
                <span>Executed</span>
              </span>
            )}

            <span className="text-[11px] font-mono text-[var(--text-muted)] flex items-center gap-1">
              <Clock className="w-3 h-3" />
              <span>{formattedTime}</span>
            </span>
          </div>

          {/* Target Metadata */}
          <div className="text-xs text-[var(--text-secondary)] font-mono">
            <span>Target: </span>
            <span className="text-[var(--text-primary)] font-semibold">
              {log.targetEmailIds?.length || 1} Email
              {(log.targetEmailIds?.length || 1) > 1 ? "s" : ""}
            </span>
            {log.targetEmailIds?.[0] && (
              <span className="text-[var(--text-muted)] text-[11px] ml-2 truncate">
                (ID: {log.targetEmailIds[0]})
              </span>
            )}
          </div>

          {/* Previous State Snapshot Callout */}
          <div className="pt-1 flex items-center gap-2 flex-wrap text-[11px]">
            <span className="text-[var(--text-muted)] font-mono">Prior Labels:</span>
            {previousLabels.length > 0 ? (
              previousLabels.map((lbl) => (
                <span
                  key={lbl}
                  className="px-1.5 py-0.5 rounded font-mono text-[10px] bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[var(--text-secondary)]"
                >
                  {lbl}
                </span>
              ))
            ) : (
              <span className="italic text-[var(--text-muted)]">None recorded</span>
            )}
            {log.previousState?.isRead !== undefined && (
              <span className="px-1.5 py-0.5 rounded font-mono text-[10px] bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[var(--text-muted)]">
                {log.previousState.isRead ? "Read" : "Unread"}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Right: 1-Click Undo Button */}
      <div className="shrink-0 self-end sm:self-center">
        {isReverted ? (
          <div className="text-right">
            <span className="font-mono text-xs text-[var(--text-muted)] block">
              Prior state restored
            </span>
            {log.revertedAt && (
              <span className="font-mono text-[10.5px] text-[var(--text-muted)]/75">
                {new Date(log.revertedAt).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            )}
          </div>
        ) : (
          <Button
            variant="secondary"
            onClick={() => onUndo(log.id)}
            disabled={isUndoing}
            className="btn-secondary stamp-press text-xs font-mono font-medium flex items-center gap-2 min-h-[44px] px-4"
            aria-label={`Undo ${log.actionType} action`}
          >
            <RotateCcw className={`w-3.5 h-3.5 ${isUndoing ? "animate-spin text-amber-400" : ""}`} />
            <span>{isUndoing ? "Reverting..." : "Undo Action"}</span>
          </Button>
        )}
      </div>
    </div>
  );
}

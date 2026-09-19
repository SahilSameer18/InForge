import { Inbox } from "lucide-react";

/**
 * Reusable Empty State Component.
 * Supports custom icons, titles, descriptions, and action triggers with
 * 44px touch targets, .stamp-press micro-interactions, and accessible WAI-ARIA status semantics.
 */
export default function EmptyState({
  icon: Icon = Inbox,
  title = "No Items Found",
  description = "There are no records matching your current filter criteria.",
  actionLabel = null,
  onAction = null,
  secondaryLabel = null,
  onSecondaryAction = null,
  className = "",
}) {
  return (
    <div
      role="status"
      aria-label={title}
      className={`panel p-10 sm:p-14 text-center space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] ${className}`}
    >
      {/* Icon Capsule */}
      <div className="w-14 h-14 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[var(--steel)] flex items-center justify-center mx-auto shadow-xs">
        <Icon className="w-7 h-7 stroke-[1.75]" />
      </div>

      {/* Typography Block */}
      <div className="space-y-1.5 max-w-md mx-auto">
        <h3 className="font-display font-semibold text-lg text-[var(--text-primary)] tracking-tight">
          {title}
        </h3>
        <p className="font-body text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
          {description}
        </p>
      </div>

      {/* Action Buttons */}
      {(onAction || onSecondaryAction) && (
        <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
          {onAction && actionLabel && (
            <button
              type="button"
              onClick={onAction}
              className="btn-primary touch-target stamp-press text-xs px-4 py-2 rounded-lg font-medium cursor-pointer"
            >
              {actionLabel}
            </button>
          )}

          {onSecondaryAction && secondaryLabel && (
            <button
              type="button"
              onClick={onSecondaryAction}
              className="touch-target stamp-press inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-mono text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-secondary)] border border-[var(--border-subtle)] transition-colors cursor-pointer"
            >
              {secondaryLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

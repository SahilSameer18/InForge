/**
 * MetricStatCard
 *
 * Renders a primary metric indicator using "The Forge" tokens.
 * Supports status badges, estimation disclaimers (for time saved calculation),
 * and zero layout shift styling.
 */
export default function MetricStatCard({
  label,
  value,
  subvalue = null,
  icon: Icon = null,
  badge = null,
  isEstimate = false,
  tooltip = null,
  variant = "default",
}) {
  const variantStyles = {
    default: "border-[var(--border-subtle)] bg-[var(--bg-primary)]",
    accent: "border-[var(--accent-primary)]/30 bg-[var(--bg-primary)] shadow-sm",
    rust: "border-[var(--rust)]/30 bg-[var(--bg-primary)]",
    steel: "border-[var(--steel)]/30 bg-[var(--bg-primary)]",
  };

  const iconVariantStyles = {
    default: "text-[var(--text-secondary)] bg-[var(--bg-secondary)] border-[var(--border-subtle)]",
    accent: "text-[var(--accent-primary)] bg-[var(--accent-primary-subtle)] border-[var(--accent-primary)]/20",
    rust: "text-[var(--rust)] bg-[var(--rust-subtle)] border-[var(--rust)]/20",
    steel: "text-[var(--steel)] bg-[var(--steel-subtle)] border-[var(--steel)]/20",
  };

  return (
    <div
      role="region"
      aria-label={label}
      className={`panel-raised rounded-2xl border p-5 sm:p-6 flex flex-col justify-between space-y-4 transition-all duration-200 ${
        variantStyles[variant] || variantStyles.default
      }`}
    >
      {/* Top row: Label & Icon */}
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs uppercase tracking-wider text-[var(--text-muted)] font-medium">
              {label}
            </span>
            {isEstimate && (
              <span
                title={tooltip || "Calculated using 15s per triage action and 60s per saved draft"}
                className="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-mono font-medium bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[var(--text-secondary)]"
              >
                estimated
              </span>
            )}
          </div>
        </div>

        {Icon && (
          <div
            className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
              iconVariantStyles[variant] || iconVariantStyles.default
            }`}
          >
            <Icon className="w-4 h-4" />
          </div>
        )}
      </div>

      {/* Middle row: Big Value & Subvalue */}
      <div className="space-y-1">
        <div className="flex items-baseline gap-2">
          <span className="font-display font-semibold text-2xl sm:text-3xl text-[var(--text-primary)] tracking-tight">
            {value}
          </span>
          {badge && (
            <span className="inline-flex items-center text-xs font-mono font-medium text-[var(--steel)]">
              {badge}
            </span>
          )}
        </div>

        {subvalue && (
          <p className="font-body text-xs text-[var(--text-secondary)] truncate">
            {subvalue}
          </p>
        )}
      </div>
    </div>
  );
}

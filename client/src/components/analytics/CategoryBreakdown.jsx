import { useMemo } from "react";
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
} from "recharts";
import { PieChart as PieIcon, ShieldCheck } from "lucide-react";

/**
 * Custom Donut Tooltip
 */
function DonutTooltip({ active, payload }) {
  if (!active || !payload || !payload.length) return null;
  const data = payload[0];

  return (
    <div className="panel-raised p-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] shadow-md text-xs space-y-1">
      <div className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
        <span
          className="w-2 h-2 rounded-full shrink-0"
          style={{ backgroundColor: data.payload.color }}
        />
        <span>{data.name}</span>
      </div>
      <div className="font-mono text-xs text-[var(--text-secondary)]">
        Count: <span className="font-semibold text-[var(--text-primary)]">{data.value}</span> ({data.payload.percentage}%)
      </div>
    </div>
  );
}

/**
 * CategoryBreakdown
 *
 * Renders Signal vs. Noise distribution donut chart and legend.
 * Uses "The Forge" token palette: Navy (#4C5FA0), Muted Slate (#6B7280), Rust (#9E3024).
 */
export default function CategoryBreakdown({
  summary = null,
  isLoading = false,
}) {
  const chartData = useMemo(() => {
    if (!summary || typeof summary.totalReceived !== "number" || summary.totalReceived === 0) {
      return [];
    }

    const total = summary.totalReceived;
    const newsletters = summary.totalNewsletters || 0;
    const cleanRate = summary.cleanRate || 0;
    const cleaned = Math.min(total, Math.round(cleanRate * total));
    const coreMail = Math.max(0, total - newsletters - cleaned);

    const items = [
      {
        name: "Actionable Core Mail",
        value: coreMail,
        color: "#4C5FA0", // Accent primary
        description: "Direct communications & protected threads",
      },
      {
        name: "Newsletters & Feeds",
        value: newsletters,
        color: "#6B7280", // Brass / muted slate
        description: "Subscriptions & marketing digests",
      },
      {
        name: "Cleaned / Archived",
        value: cleaned,
        color: "#9E3024", // Rust / cleanup
        description: "Noise reduced by approved triage",
      },
    ].filter((item) => item.value > 0);

    const sumValues = items.reduce((acc, i) => acc + i.value, 0) || total;

    return items.map((item) => ({
      ...item,
      percentage: Math.round((item.value / sumValues) * 100),
    }));
  }, [summary]);

  const cleanPercentage = summary?.cleanRate
    ? Math.round(summary.cleanRate * 100)
    : 0;

  return (
    <div
      role="region"
      aria-label="Signal vs Noise Distribution"
      className="panel-raised rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-5 sm:p-6 flex flex-col justify-between space-y-4"
    >
      {/* Header */}
      <div className="space-y-0.5 pb-2 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-2">
          <PieIcon className="w-4 h-4 text-[var(--accent-primary)]" />
          <h2 className="font-display font-semibold text-sm sm:text-base text-[var(--text-primary)]">
            Signal vs. Noise Ratio
          </h2>
        </div>
        <p className="font-body text-xs text-[var(--text-secondary)]">
          Lifetime proportion of actionable mail versus subscriptions and noise.
        </p>
      </div>

      {/* Donut Canvas with Center KPI */}
      <div className="relative h-56 w-full flex items-center justify-center">
        {isLoading ? (
          <div className="h-full w-full rounded-xl bg-[var(--bg-secondary)] skeleton-pulse flex items-center justify-center text-xs font-mono text-[var(--text-muted)]">
            Analyzing mailbox categories...
          </div>
        ) : chartData.length === 0 ? (
          <div className="h-full w-full rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 flex flex-col items-center justify-center p-6 text-center space-y-2">
            <ShieldCheck className="w-8 h-8 text-[var(--text-muted)]" />
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              No Categorized Mail Yet
            </div>
            <p className="text-xs text-[var(--text-secondary)] max-w-xs">
              Synchronize your Gmail account to evaluate categories and noise ratios.
            </p>
          </div>
        ) : (
          <>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Tooltip content={<DonutTooltip />} />
                <Pie
                  data={chartData}
                  cx="50%"
                  cy="50%"
                  innerRadius={60}
                  outerRadius={85}
                  paddingAngle={3}
                  dataKey="value"
                >
                  {chartData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} stroke="none" />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>

            {/* Donut Center Label */}
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="font-display font-bold text-xl sm:text-2xl text-[var(--text-primary)]">
                {cleanPercentage}%
              </span>
              <span className="font-mono text-xs uppercase tracking-wider text-[var(--text-muted)]">
                Clean Rate
              </span>
            </div>
          </>
        )}
      </div>

      {/* Accessible Legend & Data Table */}
      {chartData.length > 0 && !isLoading && (
        <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
          {chartData.map((item) => (
            <div
              key={item.name}
              className="flex items-center justify-between text-xs font-body"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: item.color }}
                />
                <span className="truncate text-[var(--text-primary)] font-medium">
                  {item.name}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0 font-mono">
                <span className="text-[var(--text-secondary)]">{item.value.toLocaleString()}</span>
                <span className="text-[var(--text-muted)] w-8 text-right">({item.percentage}%)</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

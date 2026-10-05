import { useState, useMemo } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { BarChart2, TrendingUp, Calendar } from "lucide-react";

/**
 * Custom Forge Tooltip for Recharts
 */
function ForgeTooltip({ active, payload, label }) {
  if (!active || !payload || !payload.length) return null;

  return (
    <div className="panel-raised p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] shadow-lg text-xs space-y-1.5 min-w-[160px]">
      <div className="font-mono text-xs text-[var(--text-muted)] border-b border-[var(--border-subtle)] pb-1 flex items-center gap-1.5">
        <Calendar className="w-3 h-3 text-[var(--steel)]" />
        <span>Week of {label}</span>
      </div>
      <div className="space-y-1 pt-0.5">
        {payload.map((item) => (
          <div key={item.dataKey} className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: item.color }}
              />
              <span className="font-body text-xs text-[var(--text-secondary)]">
                {item.name}:
              </span>
            </div>
            <span className="font-mono text-xs font-semibold text-[var(--text-primary)]">
              {item.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * VolumeChart
 *
 * Renders weekly email traffic, newsletter noise, and cleanup action volume.
 * Supports toggle between Area view and Bar view with "The Forge" token palette.
 */
export default function VolumeChart({
  reports = [],
  isLoading = false,
}) {
  const [chartMode, setChartMode] = useState("area"); // "area" | "bar"

  // Chronologically sort reports ascending for timeseries chart
  const formattedData = useMemo(() => {
    if (!Array.isArray(reports) || reports.length === 0) return [];

    const sorted = [...reports].sort(
      (a, b) => new Date(a.weekOf).getTime() - new Date(b.weekOf).getTime()
    );

    return sorted.map((r) => {
      const d = new Date(r.weekOf);
      const formattedDate = d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      });

      return {
        id: r.id || r.weekOf,
        rawDate: r.weekOf,
        label: formattedDate,
        totalReceived: r.totalReceived || 0,
        newsletterCount: r.newsletterCount || 0,
        cleanupSuggested: r.cleanupSuggested || 0,
        cleanRatePercent: Math.round((r.cleanRate || 0) * 100),
      };
    });
  }, [reports]);

  return (
    <div
      role="region"
      aria-label="Weekly Traffic & Volume Chart"
      className="panel-raised rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-5 sm:p-6 flex flex-col space-y-4"
    >
      {/* Chart Header & Controls */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-2 border-b border-[var(--border-subtle)]">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[var(--accent-primary)]" />
            <h2 className="font-display font-semibold text-sm sm:text-base text-[var(--text-primary)]">
              Weekly Volume Timeseries
            </h2>
          </div>
          <p className="font-body text-xs text-[var(--text-secondary)]">
            Total emails received vs newsletters and cleanup actions suggested.
          </p>
        </div>

        {/* Chart View Toggle */}
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] self-end sm:self-auto">
          <button
            type="button"
            onClick={() => setChartMode("area")}
            aria-label="Area chart view"
            className={`touch-target px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
              chartMode === "area"
                ? "bg-[var(--bg-primary)] text-[var(--accent-primary)] font-semibold shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5" />
            <span>Area</span>
          </button>
          <button
            type="button"
            onClick={() => setChartMode("bar")}
            aria-label="Bar chart view"
            className={`touch-target px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
              chartMode === "bar"
                ? "bg-[var(--bg-primary)] text-[var(--accent-primary)] font-semibold shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            <BarChart2 className="w-3.5 h-3.5" />
            <span>Bar</span>
          </button>
        </div>
      </div>

      {/* Chart Canvas */}
      <div className="h-72 w-full pt-2">
        {isLoading ? (
          <div className="h-full w-full rounded-xl bg-[var(--bg-secondary)] skeleton-pulse flex items-center justify-center text-xs font-mono text-[var(--text-muted)]">
            Loading timeseries metrics...
          </div>
        ) : formattedData.length === 0 ? (
          <div className="h-full w-full rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 flex flex-col items-center justify-center p-6 text-center space-y-2">
            <Calendar className="w-8 h-8 text-[var(--text-muted)]" />
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              No Weekly Reports Available Yet
            </div>
            <p className="text-xs text-[var(--text-secondary)] max-w-sm">
              Inbox health aggregations generate automatically every Sunday at 00:00 UTC, or backfill when new mail is synced.
            </p>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            {chartMode === "area" ? (
              <AreaChart data={formattedData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="totalReceivedGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#4C5FA0" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#4C5FA0" stopOpacity={0.0} />
                  </linearGradient>
                  <linearGradient id="newsletterGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#6B7280" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#6B7280" stopOpacity={0.0} />
                  </linearGradient>
                  <linearGradient id="cleanupGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#9E3024" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#9E3024" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" opacity={0.5} />
                <XAxis
                  dataKey="label"
                  stroke="var(--text-muted)"
                  fontSize={11}
                  tickLine={false}
                  axisLine={{ stroke: "var(--border-subtle)" }}
                />
                <YAxis
                  stroke="var(--text-muted)"
                  fontSize={11}
                  tickLine={false}
                  axisLine={{ stroke: "var(--border-subtle)" }}
                  allowDecimals={false}
                />
                <Tooltip content={<ForgeTooltip />} />
                <Legend
                  verticalAlign="top"
                  height={36}
                  formatter={(val) => (
                    <span className="font-body text-xs text-[var(--text-secondary)]">{val}</span>
                  )}
                />
                <Area
                  type="monotone"
                  dataKey="totalReceived"
                  name="Total Received"
                  stroke="#4C5FA0"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#totalReceivedGrad)"
                />
                <Area
                  type="monotone"
                  dataKey="newsletterCount"
                  name="Newsletters"
                  stroke="#6B7280"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#newsletterGrad)"
                />
                <Area
                  type="monotone"
                  dataKey="cleanupSuggested"
                  name="Cleanups Suggested"
                  stroke="#9E3024"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#cleanupGrad)"
                />
              </AreaChart>
            ) : (
              <BarChart data={formattedData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" opacity={0.5} />
                <XAxis
                  dataKey="label"
                  stroke="var(--text-muted)"
                  fontSize={11}
                  tickLine={false}
                  axisLine={{ stroke: "var(--border-subtle)" }}
                />
                <YAxis
                  stroke="var(--text-muted)"
                  fontSize={11}
                  tickLine={false}
                  axisLine={{ stroke: "var(--border-subtle)" }}
                  allowDecimals={false}
                />
                <Tooltip content={<ForgeTooltip />} />
                <Legend
                  verticalAlign="top"
                  height={36}
                  formatter={(val) => (
                    <span className="font-body text-xs text-[var(--text-secondary)]">{val}</span>
                  )}
                />
                <Bar
                  dataKey="totalReceived"
                  name="Total Received"
                  fill="#4C5FA0"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="newsletterCount"
                  name="Newsletters"
                  fill="#6B7280"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="cleanupSuggested"
                  name="Cleanups Suggested"
                  fill="#9E3024"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            )}
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

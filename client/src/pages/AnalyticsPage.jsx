import { useState, useEffect } from "react";
import {
  BarChart3,
  MailCheck,
  Clock,
  Zap,
  TrendingUp,
  RefreshCw,
  ShieldCheck,
  AlertCircle,
  HelpCircle,
} from "lucide-react";
import { useAuth } from "../hooks/useAuth.js";
import { getAnalyticsSummary, getWeeklyReports } from "../api/analytics.api.js";
import MetricStatCard from "../components/analytics/MetricStatCard.jsx";
import VolumeChart from "../components/analytics/VolumeChart.jsx";
import CategoryBreakdown from "../components/analytics/CategoryBreakdown.jsx";
import Button from "../components/ui/Button.jsx";

/**
 * Format seconds into a friendly human-readable string (hours & minutes).
 */
function formatTimeSaved(totalSeconds) {
  if (!totalSeconds || totalSeconds <= 0) return "0 min";
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);

  if (hours > 0) {
    return `${hours}h ${minutes > 0 ? `${minutes}m` : ""}`;
  }
  return `${minutes} min`;
}

/**
 * AnalyticsSkeleton
 *
 * Full-layout skeleton preserving exact grid dimensions for Zero Cumulative Layout Shift (CLS).
 */
export function AnalyticsSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading analytics dashboard"
      className="max-w-6xl mx-auto space-y-6 sm:space-y-8 animate-pulse"
    >
      {/* Header Skeleton */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
        <div className="space-y-2">
          <div className="h-7 sm:h-8 bg-[var(--border-subtle)] rounded-lg w-64" />
          <div className="h-4 bg-[var(--border-subtle)] rounded w-80 opacity-70" />
        </div>
        <div className="h-9 bg-[var(--border-subtle)] rounded-xl w-36" />
      </div>

      {/* Stat Cards Grid Skeleton */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="panel-raised p-5 sm:p-6 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] h-32 flex flex-col justify-between"
          >
            <div className="flex items-center justify-between">
              <div className="h-3.5 bg-[var(--border-subtle)] rounded w-24" />
              <div className="w-8 h-8 rounded-xl bg-[var(--border-subtle)]" />
            </div>
            <div className="h-8 bg-[var(--border-subtle)] rounded w-28" />
          </div>
        ))}
      </div>

      {/* Charts Grid Skeleton */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 panel-raised p-6 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] h-96 flex flex-col justify-between">
          <div className="h-5 bg-[var(--border-subtle)] rounded w-48" />
          <div className="h-72 bg-[var(--border-subtle)]/40 rounded-xl" />
        </div>
        <div className="panel-raised p-6 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] h-96 flex flex-col justify-between">
          <div className="h-5 bg-[var(--border-subtle)] rounded w-36" />
          <div className="h-56 bg-[var(--border-subtle)]/40 rounded-full w-56 mx-auto" />
        </div>
      </div>
    </div>
  );
}

/**
 * AnalyticsPage
 *
 * Visual dashboard tracking weekly email traffic, newsletter noise reduction,
 * reply velocity, and estimated user time saved.
 *
 * Lazy loaded with React.lazy in AppRoutes to isolate Recharts bundle size.
 */
export default function AnalyticsPage() {
  const { account, accounts } = useAuth();
  const activeAccountId = (account || accounts?.[0] || null)?.id;

  const [timeWindow, setTimeWindow] = useState(12); // 4, 8, 12, 26 weeks
  const [summary, setSummary] = useState(null);
  const [reports, setReports] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);

  useEffect(() => {
    let isMounted = true;
    const controller = new AbortController();

    async function load() {
      try {
        const [sumData, repData] = await Promise.all([
          getAnalyticsSummary({ accountId: activeAccountId }, controller.signal),
          getWeeklyReports({ accountId: activeAccountId, weeks: timeWindow }, controller.signal),
        ]);

        if (isMounted) {
          setSummary(sumData || null);
          setReports(repData || []);
        }
      } catch (err) {
        if (isMounted && err.name !== "CanceledError" && err.name !== "AbortError") {
          setErrorMessage(
            err.response?.data?.message || "Failed to load inbox analytics. Please retry."
          );
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    }

    load();

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [activeAccountId, timeWindow]);

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    setErrorMessage(null);
    try {
      const [sumData, repData] = await Promise.all([
        getAnalyticsSummary({ accountId: activeAccountId }),
        getWeeklyReports({ accountId: activeAccountId, weeks: timeWindow }),
      ]);
      setSummary(sumData || null);
      setReports(repData || []);
    } catch (err) {
      setErrorMessage(
        err.response?.data?.message || "Failed to refresh inbox analytics. Please retry."
      );
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleTimeWindowChange = (w) => {
    setIsLoading(true);
    setTimeWindow(w);
  };

  if (isLoading && !summary && reports.length === 0) {
    return <AnalyticsSkeleton />;
  }

  const cleanRateDisplay = summary?.cleanRate
    ? `${(summary.cleanRate * 100).toFixed(1)}%`
    : "0.0%";

  const velocityDisplay =
    typeof summary?.avgReplyVelocityHours === "number"
      ? `${summary.avgReplyVelocityHours}h`
      : summary?.currentReplyBacklog !== undefined
      ? `${summary.currentReplyBacklog} pending`
      : "—";

  return (
    <div className="max-w-6xl mx-auto space-y-6 sm:space-y-8">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-[var(--accent-primary)]" />
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[var(--text-primary)] tracking-tight">
              Inbox Health & Analytics
            </h1>
          </div>
          <p className="font-body text-xs sm:text-sm text-[var(--text-secondary)]">
            Volume trends, noise reduction efficiency, and response velocity across your mailbox.
          </p>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2 self-stretch sm:self-auto justify-end">
          {/* Time Window Selector */}
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
            {[4, 8, 12, 26].map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => handleTimeWindowChange(w)}
                className={`touch-target px-2.5 py-1 rounded-lg text-xs font-mono font-medium transition-colors cursor-pointer ${
                  timeWindow === w
                    ? "bg-[var(--bg-primary)] text-[var(--accent-primary)] font-semibold shadow-xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                {w}w
              </button>
            ))}
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={handleManualRefresh}
            isLoading={isRefreshing}
            className="flex items-center gap-1.5 touch-target min-h-[44px]"
            title="Refresh analytics"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </Button>
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-[var(--rust-subtle)] border border-[var(--rust)]/30 text-[var(--rust)] flex items-center justify-between text-xs"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="font-mono text-xs hover:underline cursor-pointer ml-3"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Primary KPI Metric Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Metric 1: Emails Triaged */}
        <MetricStatCard
          label="Emails Triaged"
          value={summary?.totalReceived?.toLocaleString() || "0"}
          subvalue={`${summary?.weeksTracked || 0} completed weeks tracked`}
          icon={MailCheck}
          variant="accent"
        />

        {/* Metric 2: Noise Reduction Clean Rate */}
        <MetricStatCard
          label="Noise Reduction"
          value={cleanRateDisplay}
          subvalue={`${summary?.totalNewsletters || 0} subscriptions parsed`}
          icon={TrendingUp}
          variant="steel"
        />

        {/* Metric 3: Time Saved (Estimated) */}
        <MetricStatCard
          label="Time Saved"
          value={formatTimeSaved(summary?.totalTimeSavedSeconds)}
          subvalue="15s/action + 60s/saved draft"
          icon={Clock}
          isEstimate={true}
          tooltip="Estimated based on 15s saved per approved triage proposal and 60s saved per AI draft saved to Gmail"
          variant="default"
        />

        {/* Metric 4: Reply Velocity / Backlog */}
        <MetricStatCard
          label="Reply Velocity"
          value={velocityDisplay}
          subvalue={
            summary?.currentReplyBacklog !== undefined
              ? `${summary.currentReplyBacklog} threads awaiting reply`
              : "Average turnaround"
          }
          icon={Zap}
          variant="rust"
        />
      </div>

      {/* Visual Charts Grid: Volume Timeseries (2/3) + Signal vs Noise (1/3) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <VolumeChart reports={reports} isLoading={isLoading && !isRefreshing} />
        </div>
        <div className="lg:col-span-1">
          <CategoryBreakdown summary={summary} isLoading={isLoading && !isRefreshing} />
        </div>
      </div>

      {/* Analytics Methodology & Invariant Disclosure Card */}
      <div className="panel p-5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] flex items-start gap-3 text-xs">
        <HelpCircle className="w-4 h-4 text-[var(--steel)] shrink-0 mt-0.5" />
        <div className="space-y-1 text-[var(--text-secondary)] leading-relaxed">
          <p className="font-medium text-[var(--text-primary)]">
            Aggregation Schedule & Estimation Methodology
          </p>
          <p>
            Weekly health reports aggregate every Sunday at 00:00 UTC using idempotent constraints on{" "}
            <code className="font-mono text-xs text-[var(--text-primary)]">(accountId, weekOf)</code>.
            Time saved is an estimate calculated as:{" "}
            <span className="font-mono text-xs text-[var(--text-primary)]">
              (executed_actions × 15s) + (saved_drafts × 60s)
            </span>.
            InForge never automates outbound reply sending.
          </p>
        </div>
      </div>

      {/* System Invariant Footnote */}
      <div className="pt-2 flex items-center justify-between text-xs text-[var(--text-muted)] font-mono">
        <div className="flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-[var(--steel)]" />
          <span>Idempotent Analytics Aggregation Invariant</span>
        </div>
        <span>InForge Core v1.0</span>
      </div>
    </div>
  );
}

import { useState, useEffect, useRef } from "react";
import {
  ShieldAlert,
  Search,
  ChevronLeft,
  ChevronRight,
  Info,
  Check,
  Ban,
  RotateCcw,
} from "lucide-react";
import { getSenderProfiles, updateSenderOverride } from "../../api/senders.api.js";
import Button from "../ui/Button.jsx";

const PAGE_SIZE = 10;

/**
 * SenderTrustList
 *
 * Renders sender memory reputation management with advisory EMA trust scores
 * and explicit user overrides (ALWAYS_TRUST | ALWAYS_PROTECT).
 *
 * Invariant Guarantee (Rule 3):
 * Trust scores and ALWAYS_TRUST are advisory only and NEVER make the Safety Engine more permissive.
 */
export default function SenderTrustList({ accountId = null }) {
  const [profiles, setProfiles] = useState([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [actionInProgress, setActionInProgress] = useState(null);
  const [feedbackMessage, setFeedbackMessage] = useState(null);

  // Debounce search input changes
  const searchTimeoutRef = useRef(null);
  const handleSearchChange = (e) => {
    const val = e.target.value;
    setSearchInput(val);

    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
    }
    searchTimeoutRef.current = setTimeout(() => {
      setIsLoading(true);
      setSearch(val);
      setOffset(0);
    }, 350);
  };

  useEffect(() => {
    let isMounted = true;
    const controller = new AbortController();

    async function load() {
      try {
        const data = await getSenderProfiles(
          {
            accountId: accountId || undefined,
            limit: PAGE_SIZE,
            offset,
            search: search.trim() || undefined,
          },
          controller.signal
        );

        if (isMounted && data) {
          setProfiles(data.profiles || []);
          setTotal(data.total || 0);
        }
      } catch (err) {
        if (isMounted && err.name !== "CanceledError" && err.name !== "AbortError") {
          setFeedbackMessage({
            type: "error",
            text: "Failed to load sender profiles. Please try again.",
          });
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    load();

    return () => {
      isMounted = false;
      controller.abort();
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current);
      }
    };
  }, [accountId, offset, search]);

  const handleOverrideChange = async (domain, newOverride) => {
    try {
      setActionInProgress(domain);
      setFeedbackMessage(null);

      await updateSenderOverride(domain, newOverride, accountId);

      // Optimistically update local state
      setProfiles((prev) =>
        prev.map((p) =>
          p.senderDomain === domain ? { ...p, userOverride: newOverride } : p
        )
      );

      const label =
        newOverride === "ALWAYS_PROTECT"
          ? "marked as Always Protected (Rule 1)"
          : newOverride === "ALWAYS_TRUST"
          ? "marked as Always Trusted (excluded from suggestions)"
          : "override cleared";

      setFeedbackMessage({
        type: "success",
        text: `Sender ${domain} ${label}.`,
      });
    } catch (err) {
      setFeedbackMessage({
        type: "error",
        text: err.response?.data?.message || `Failed to update override for ${domain}.`,
      });
    } finally {
      setActionInProgress(null);
    }
  };

  const handlePrevPage = () => {
    setIsLoading(true);
    setOffset((prev) => Math.max(0, prev - PAGE_SIZE));
  };

  const handleNextPage = () => {
    setIsLoading(true);
    setOffset((prev) => prev + PAGE_SIZE);
  };

  const totalPages = Math.ceil(total / PAGE_SIZE) || 1;
  const currentPage = Math.floor(offset / PAGE_SIZE) + 1;

  return (
    <section
      role="region"
      aria-label="Sender Memory and Advisory Trust Management"
      className="panel-raised p-6 sm:p-8 rounded-2xl border border-[var(--border-subtle)] space-y-6"
    >
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-[var(--accent-primary)]" />
            <h2 className="font-display font-semibold text-base text-[var(--text-primary)]">
              Sender Memory & Reputation
            </h2>
          </div>
          <p className="font-body text-xs text-[var(--text-secondary)]">
            Advisory trust scores and explicit safety override rules per sender domain.
          </p>
        </div>

        {/* Search Input */}
        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none" />
          <input
            type="text"
            value={searchInput}
            onChange={handleSearchChange}
            placeholder="Search domain..."
            aria-label="Search sender domain"
            className="w-full pl-9 pr-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
          />
        </div>
      </div>

      {/* Advisory Trust Invariant Copy (Rule 3) */}
      <div
        role="note"
        className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] flex items-start gap-3 text-xs"
      >
        <Info className="w-4 h-4 text-[var(--accent-primary)] shrink-0 mt-0.5" />
        <div className="space-y-1 text-[var(--text-secondary)] leading-relaxed">
          <p className="font-medium text-[var(--text-primary)]">
            Advisory Sender Memory & Safety Invariant
          </p>
          <p>
            Trust scores are calculated via bounded Exponential Moving Average (EMA) and are strictly advisory.
            <strong className="text-[var(--text-primary)]"> Trust scores NEVER make the Safety Engine more permissive.</strong>
          </p>
          <ul className="list-disc list-inside space-y-0.5 pt-1 text-[var(--text-muted)]">
            <li>
              <strong className="text-[var(--text-secondary)]">Always Protect:</strong> Enforces Rule 1 protection; archive/trash proposals are permanently denied.
            </li>
            <li>
              <strong className="text-[var(--text-secondary)]">Always Trust:</strong> Advisory badge; excludes the sender from automated cleanup suggestions.
            </li>
          </ul>
        </div>
      </div>

      {/* Status Feedback Banner */}
      {feedbackMessage && (
        <div
          role="status"
          className={`p-3 rounded-xl border text-xs flex items-center justify-between ${
            feedbackMessage.type === "error"
              ? "bg-[var(--rust-subtle)] border-[var(--rust)]/30 text-[var(--rust)]"
              : "bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
          }`}
        >
          <span>{feedbackMessage.text}</span>
          <button
            type="button"
            onClick={() => setFeedbackMessage(null)}
            className="font-mono text-xs hover:underline cursor-pointer ml-3"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Senders Table / List */}
      <div className="border border-[var(--border-subtle)] rounded-xl overflow-hidden bg-[var(--bg-primary)]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)] font-mono text-[var(--text-muted)] uppercase tracking-wider">
                <th scope="col" className="py-3 px-4 font-medium">Sender Domain</th>
                <th scope="col" className="py-3 px-4 font-medium">Advisory Trust</th>
                <th scope="col" className="py-3 px-4 font-medium">Volume</th>
                <th scope="col" className="py-3 px-4 font-medium">Status & Override</th>
                <th scope="col" className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] font-body">
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td className="py-3 px-4">
                      <div className="h-3.5 bg-[var(--border-subtle)] rounded w-32" />
                    </td>
                    <td className="py-3 px-4">
                      <div className="h-3 bg-[var(--border-subtle)] rounded w-24" />
                    </td>
                    <td className="py-3 px-4">
                      <div className="h-3 bg-[var(--border-subtle)] rounded w-12" />
                    </td>
                    <td className="py-3 px-4">
                      <div className="h-5 bg-[var(--border-subtle)] rounded-full w-20" />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="h-7 bg-[var(--border-subtle)] rounded w-16 ml-auto" />
                    </td>
                  </tr>
                ))
              ) : profiles.length === 0 ? (
                <tr>
                  <td colSpan="5" className="py-8 text-center text-[var(--text-muted)]">
                    {search ? `No senders found matching "${search}".` : "No sender profiles recorded yet."}
                  </td>
                </tr>
              ) : (
                profiles.map((profile) => {
                  const score = typeof profile.trustScore === "number" ? profile.trustScore : 0.5;
                  const scorePercent = Math.round(score * 100);
                  const isOperating = actionInProgress === profile.senderDomain;

                  return (
                    <tr
                      key={profile.id || profile.senderDomain}
                      className="hover:bg-[var(--bg-secondary)]/50 transition-colors"
                    >
                      {/* Domain */}
                      <td className="py-3 px-4 font-medium text-[var(--text-primary)]">
                        <span className="font-mono text-xs">{profile.senderDomain}</span>
                      </td>

                      {/* Advisory Trust Bar */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <div
                            className="w-20 h-2 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-subtle)] overflow-hidden"
                            title={`Advisory trust score: ${score.toFixed(2)}`}
                          >
                            <div
                              className={`h-full transition-all duration-300 ${
                                score >= 0.7
                                  ? "bg-emerald-500"
                                  : score <= 0.3
                                  ? "bg-[var(--rust)]"
                                  : "bg-[var(--steel)]"
                              }`}
                              style={{ width: `${Math.min(100, Math.max(5, scorePercent))}%` }}
                            />
                          </div>
                          <span className="font-mono text-xs text-[var(--text-secondary)]">
                            {score.toFixed(2)}
                          </span>
                        </div>
                      </td>

                      {/* Volume */}
                      <td className="py-3 px-4 font-mono text-[var(--text-secondary)]">
                        {profile.totalReceived || 0}
                      </td>

                      {/* User Override Status */}
                      <td className="py-3 px-4">
                        {profile.userOverride === "ALWAYS_PROTECT" ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-mono font-medium bg-[var(--rust-subtle)] text-[var(--rust)] border border-[var(--rust)]/30">
                            <Ban className="w-3 h-3" />
                            <span>ALWAYS_PROTECT</span>
                          </span>
                        ) : profile.userOverride === "ALWAYS_TRUST" ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-mono font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                            <Check className="w-3 h-3" />
                            <span>ALWAYS_TRUST</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-mono text-[var(--text-muted)] bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
                            Advisory
                          </span>
                        )}
                      </td>

                      {/* Interactive Controls */}
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {profile.userOverride ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={isOperating}
                              onClick={() => handleOverrideChange(profile.senderDomain, null)}
                              title="Clear override"
                              className="text-xs h-8 px-2 min-h-[44px] touch-target"
                            >
                              <RotateCcw className="w-3.5 h-3.5 mr-1" />
                              <span>Clear</span>
                            </Button>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={isOperating}
                                onClick={() => handleOverrideChange(profile.senderDomain, "ALWAYS_PROTECT")}
                                title="Protect: forces Rule 1 deny on trash/archive"
                                className="touch-target px-2.5 py-1 rounded text-xs font-medium text-[var(--rust)] hover:bg-[var(--rust-subtle)] border border-[var(--rust)]/30 transition-colors cursor-pointer disabled:opacity-50 min-h-[44px] flex items-center"
                              >
                                Protect
                              </button>
                              <button
                                type="button"
                                disabled={isOperating}
                                onClick={() => handleOverrideChange(profile.senderDomain, "ALWAYS_TRUST")}
                                title="Trust: excludes from cleanup suggestions"
                                className="touch-target px-2.5 py-1 rounded text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 border border-emerald-500/30 transition-colors cursor-pointer disabled:opacity-50 min-h-[44px] flex items-center"
                              >
                                Trust
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        <div className="p-3 border-t border-[var(--border-subtle)] bg-[var(--bg-secondary)] flex items-center justify-between text-xs">
          <span className="font-mono text-[var(--text-muted)]">
            Showing {profiles.length > 0 ? offset + 1 : 0}–{Math.min(offset + PAGE_SIZE, total)} of {total} senders
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={offset === 0 || isLoading}
              onClick={handlePrevPage}
              aria-label="Previous page"
              className="touch-target p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-primary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer min-h-[44px] min-w-[44px] flex items-center justify-center"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="font-mono text-[var(--text-secondary)] px-1">
              Page {currentPage} of {totalPages}
            </span>
            <button
              type="button"
              disabled={offset + PAGE_SIZE >= total || isLoading}
              onClick={handleNextPage}
              aria-label="Next page"
              className="touch-target p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-primary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer min-h-[44px] min-w-[44px] flex items-center justify-center"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

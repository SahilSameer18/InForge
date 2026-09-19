import { Inbox, ChevronDown, RefreshCw } from "lucide-react";
import EmailRow from "./EmailRow.jsx";
import { SkeletonTable } from "../ui/Skeleton.jsx";

export default function EmailList({
  emails = [],
  loading = false,
  loadingMore = false,
  error = null,
  hasMore = false,
  onLoadMore,
  onRefresh,
  selectedEmailId = null,
  onSelectEmail,
  customSkeletonMessage = "Synchronizing encrypted inbox streams...",
}) {
  // Initial loading with custom multi-variant skeleton
  if (loading) {
    return (
      <SkeletonTable
        count={7}
        message={customSkeletonMessage}
        subMessage="Applying Tier-1 deterministic classification guards"
      />
    );
  }

  // Error state
  if (error) {
    return (
      <div className="panel p-8 text-center space-y-4 rounded-xl border border-[var(--rust)]/30 bg-[var(--rust-subtle)]/20">
        <div className="w-10 h-10 rounded-full bg-[var(--rust-subtle)] text-[var(--rust)] flex items-center justify-center mx-auto">
          <RefreshCw className="w-5 h-5" />
        </div>
        <div className="space-y-1">
          <h3 className="font-display font-medium text-base text-[var(--text-primary)]">
            Failed to Load Inbox Stream
          </h3>
          <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">{error}</p>
        </div>
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            className="btn-primary touch-target text-xs px-4 py-2 rounded-lg cursor-pointer"
          >
            Retry Connection
          </button>
        )}
      </div>
    );
  }

  // Empty state
  if (!emails || emails.length === 0) {
    return (
      <div className="panel p-12 text-center space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)]">
        <div className="w-12 h-12 rounded-full bg-[var(--bg-secondary)] text-[var(--text-muted)] flex items-center justify-center mx-auto">
          <Inbox className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h3 className="font-display font-semibold text-lg text-[var(--text-primary)]">
            No Messages in This Category
          </h3>
          <p className="text-xs text-[var(--text-secondary)] max-w-sm mx-auto">
            All incoming messages are deterministically evaluated by InForge safety policies.
          </p>
        </div>
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            className="touch-target inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-mono text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Check for New Mail</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      role="table"
      aria-label="Inbox Messages"
      className="panel rounded-xl overflow-hidden border border-[var(--border-subtle)] shadow-xs bg-[var(--bg-primary)]"
    >
      {/* Table Column Header (Visible on Desktop / Compact Grid) */}
      <div
        role="row"
        className="hidden @[900px]:grid @[900px]:grid-cols-[200px_1fr_130px_110px] gap-3 px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)] font-mono text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider select-none"
      >
        <div role="columnheader">Sender</div>
        <div role="columnheader">Subject & Snippet</div>
        <div role="columnheader">Policy Tag</div>
        <div role="columnheader" className="justify-self-end">
          Received
        </div>
      </div>

      {/* Row List */}
      <div role="rowgroup" className="divide-y divide-[var(--border-subtle)]">
        {emails.map((email) => (
          <EmailRow
            key={email.id}
            email={email}
            isSelected={selectedEmailId === email.id}
            onSelect={onSelectEmail}
          />
        ))}
      </div>

      {/* Load More Pagination Trigger */}
      {hasMore && (
        <div className="p-4 border-t border-[var(--border-subtle)] bg-[var(--bg-secondary)] flex justify-center">
          <button
            type="button"
            onClick={onLoadMore}
            disabled={loadingMore}
            className="touch-target flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium font-mono text-[var(--text-primary)] bg-[var(--bg-primary)] border border-[var(--border-subtle)] hover:border-[var(--ember)] transition-colors cursor-pointer disabled:opacity-50"
          >
            {loadingMore ? (
              <span className="inline-flex items-center gap-2">
                <span className="status-dot status-dot--pending" />
                Loading Additional Records...
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5">
                <ChevronDown className="w-4 h-4" />
                Load More Messages
              </span>
            )}
          </button>
        </div>
      )}
    </div>
  );
}

import { ChevronDown, RefreshCw, Inbox, Search, ShieldCheck } from "lucide-react";
import EmailRow from "./EmailRow.jsx";
import { SkeletonTable } from "../ui/Skeleton.jsx";
import EmptyState from "../feedback/EmptyState.jsx";
import FirstSyncProgress from "../onboarding/FirstSyncProgress.jsx";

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
  isInitialSync = false,
  category = null,
  searchQuery = "",
  onClearSearch = null,
  onResetCategory = null,
}) {
  // Initial onboarding screen if account has 0 emails and is running its initial backfill sync
  if (isInitialSync && (!emails || emails.length === 0)) {
    return <FirstSyncProgress onRefresh={onRefresh} />;
  }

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

  // Contextual Empty state
  if (!emails || emails.length === 0) {
    if (searchQuery) {
      return (
        <EmptyState
          icon={Search}
          title={`No results for "${searchQuery}"`}
          description="Try searching with different keywords, sender addresses, or subject lines."
          actionLabel="Clear Search"
          onAction={onClearSearch}
          secondaryLabel="Refresh Stream"
          onSecondaryAction={onRefresh}
        />
      );
    }

    if (category === "PROTECTED") {
      return (
        <EmptyState
          icon={ShieldCheck}
          title="No Protected Alerts Found"
          description="No financial statements, 2FA security alerts, or government notices detected in your mailbox."
          actionLabel="View All Mail"
          onAction={onResetCategory}
          secondaryLabel="Check for New Mail"
          onSecondaryAction={onRefresh}
        />
      );
    }

    return (
      <EmptyState
        icon={Inbox}
        title={category ? `No ${category.toLowerCase()} messages` : "Mailbox Invariant Guard Active"}
        description="All incoming messages are deterministically evaluated by InForge safety policies. No messages currently in this view."
        actionLabel={category ? "View All Mail" : "Check for New Mail"}
        onAction={category ? onResetCategory : onRefresh}
      />
    );
  }

  return (
    <div
      role="table"
      aria-label="Inbox Messages"
      className="panel rounded-xl overflow-hidden border border-[var(--border-subtle)] shadow-xs"
    >
      {/* Table Column Header (Visible on Desktop / Compact Grid) */}
      <div
        role="row"
        className="hidden @[900px]:grid @table:grid @[900px]:grid-cols-[200px_1fr_130px_110px] @table:grid-cols-[200px_1fr_130px_110px] gap-3 px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)] font-mono text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider select-none"
      >
        <div role="columnheader">Sender</div>
        <div role="columnheader">Subject & Snippet</div>
        <div role="columnheader">Policy Tag</div>
        <div role="columnheader" className="justify-self-end">
          Received
        </div>
      </div>

      {/* Row Feed */}
      <div className="divide-y divide-[var(--border-subtle)]">
        {emails.map((email) => (
          <EmailRow
            key={email.id}
            email={email}
            isSelected={email.id === selectedEmailId}
            onSelect={onSelectEmail}
          />
        ))}
      </div>

      {/* Load More Trigger / Sentinel */}
      {hasMore && (
        <div className="p-4 border-t border-[var(--border-subtle)] flex justify-center bg-[var(--bg-secondary)]/30">
          <button
            type="button"
            onClick={onLoadMore}
            disabled={loadingMore}
            className="touch-target stamp-press inline-flex items-center gap-2 px-5 py-2 rounded-lg text-xs font-mono font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-secondary)] border border-[var(--border-subtle)] transition-colors cursor-pointer disabled:opacity-50"
          >
            {loadingMore ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-[var(--accent-primary)]" />
                <span>Loading more messages...</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Load Older Messages</span>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
}

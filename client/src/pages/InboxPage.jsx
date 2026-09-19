import { useState, useEffect, useMemo } from "react";
import { Search, X, ShieldAlert, Sparkles, RefreshCw } from "lucide-react";
import { useEmails } from "../hooks/useEmails.js";
import { useDebounce } from "../hooks/useDebounce.js";
import { useSync } from "../hooks/useSync.js";
import CategoryFilters from "../components/inbox/CategoryFilters.jsx";
import EmailList from "../components/inbox/EmailList.jsx";
import EmailDetailDrawer from "../components/inbox/EmailDetailDrawer.jsx";
import Button from "../components/ui/Button.jsx";

export default function InboxPage() {
  const [searchInput, setSearchInput] = useState("");
  const [selectedEmail, setSelectedEmail] = useState(null);
  const debouncedSearch = useDebounce(searchInput, 300);

  const {
    emails,
    loading,
    loadingMore,
    error,
    category,
    setCategory,
    setSearch,
    hasMore,
    loadMore,
    refresh,
    selectedEmailId,
    setSelectedEmailId,
  } = useEmails();

  const { isSyncing, triggerSync, lastSyncedAt } = useSync();

  // Sync debounced search to query hook
  useEffect(() => {
    setSearch(debouncedSearch);
  }, [debouncedSearch, setSearch]);

  const handleClearSearch = () => {
    setSearchInput("");
    setSearch("");
  };

  const handleSyncClick = async () => {
    try {
      await triggerSync();
      refresh();
    } catch {
      // Handled via useSync context
    }
  };

  // Select contextual skeleton message based on active category
  const customSkeletonMessage = useMemo(() => {
    if (category === "PROTECTED") {
      return "Filtering protected financial, security, and legal alerts...";
    }
    if (category === "RECEIPT") {
      return "Extracting commercial invoices and payment receipts...";
    }
    if (category === "NEWSLETTER") {
      return "Inspecting newsletter headers and unsubscribe signatures...";
    }
    if (category === "PERSONAL") {
      return "Parsing personal human correspondence streams...";
    }
    return "Categorizing live mailbox headers with zero-persistence body proxy...";
  }, [category]);

  const handleSelectEmail = (email) => {
    setSelectedEmail(email);
    setSelectedEmailId(email.id);
  };

  const handleCloseDrawer = () => {
    setSelectedEmail(null);
    setSelectedEmailId(null);
  };

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      {/* Workspace Header Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[var(--text-primary)] tracking-tight">
            Protected Mailbox Stream
          </h2>
          <p className="font-body text-xs text-[var(--text-secondary)] mt-0.5">
            Deterministic header & regex categorization with zero persistent body footprint.
          </p>
        </div>

        {/* Search Bar & Action Badges */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          {/* Debounced Search Input */}
          <div className="relative min-w-[240px] sm:min-w-[280px]">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search sender, subject..."
              aria-label="Search emails"
              className="w-full bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--border-subtle)] focus:border-[var(--ember)] rounded-xl pl-9 pr-8 py-2 text-xs font-body focus:outline-none transition-colors placeholder:text-[var(--text-muted)]"
            />
            {searchInput && (
              <button
                type="button"
                onClick={handleClearSearch}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Sync Trigger Button */}
          <Button
            variant="secondary"
            size="sm"
            onClick={handleSyncClick}
            disabled={isSyncing}
            className="flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? "animate-spin text-[var(--ember)]" : ""}`} />
            <span>{isSyncing ? "Syncing..." : "Sync Now"}</span>
          </Button>

          <div className="hidden xl:flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-mono bg-[var(--steel-subtle)] text-[var(--steel)] border border-[var(--border-subtle)]">
              <ShieldAlert className="w-3.5 h-3.5" />
              Rule 1 Active
            </span>
          </div>
        </div>
      </div>

      {/* Category Filter Pills & Last Synced Timestamp */}
      <div className="flex items-center justify-between gap-3">
        <CategoryFilters
          activeCategory={category}
          onSelectCategory={setCategory}
          className="flex-1"
        />

        <div className="hidden sm:flex items-center gap-3 font-mono text-[11px] text-[var(--text-muted)] shrink-0">
          {lastSyncedAt && (
            <span>Updated {new Date(lastSyncedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
          )}
          <div className="flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[var(--ember)]" />
            <span>Tier-1 Engine</span>
          </div>
        </div>
      </div>

      {/* Main Email Table List with Dual Skeletons & Empty States */}
      <EmailList
        emails={emails}
        loading={loading}
        loadingMore={loadingMore}
        error={error}
        hasMore={hasMore}
        onLoadMore={loadMore}
        onRefresh={refresh}
        selectedEmailId={selectedEmailId}
        onSelectEmail={handleSelectEmail}
        customSkeletonMessage={customSkeletonMessage}
        isInitialSync={isSyncing && (!emails || emails.length === 0) && !debouncedSearch && !category}
        category={category}
        searchQuery={debouncedSearch}
        onClearSearch={handleClearSearch}
        onResetCategory={() => setCategory(null)}
      />

      {/* Adaptive Detail Drawer */}
      <EmailDetailDrawer
        email={selectedEmail}
        isOpen={Boolean(selectedEmail)}
        onClose={handleCloseDrawer}
        onArchive={() => {
          handleCloseDrawer();
          refresh();
        }}
      />
    </div>
  );
}

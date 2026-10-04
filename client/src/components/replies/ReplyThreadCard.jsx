import { useMemo } from "react";
import {
  Clock,
  AlertCircle,
  CheckCircle2,
  FileEdit,
  ExternalLink,
  Archive,
  RefreshCw,
} from "lucide-react";

const URGENCY_CONFIG = {
  CRITICAL: {
    label: "Critical",
    badgeClass: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20",
    dotClass: "bg-red-500",
  },
  TODAY: {
    label: "Due today",
    badgeClass: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
    dotClass: "bg-amber-500",
  },
  THIS_WEEK: {
    label: "This week",
    badgeClass: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20",
    dotClass: "bg-blue-500",
  },
  FLEXIBLE: {
    label: "Flexible",
    badgeClass: "bg-neutral-500/10 text-neutral-600 dark:text-neutral-400 border-neutral-500/20",
    dotClass: "bg-neutral-400",
  },
};

/**
 * Format relative time or clean date display.
 */
function formatTimeAgo(dateString) {
  if (!dateString) return "";
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffDays = Math.floor(diffHours / 24);

  if (diffHours < 1) {
    const diffMinutes = Math.max(1, Math.floor(diffMs / (1000 * 60)));
    return `${diffMinutes}m ago`;
  }
  if (diffHours < 24) {
    return `${diffHours}h ago`;
  }
  if (diffDays === 1) {
    return "Yesterday";
  }
  if (diffDays < 7) {
    return `${diffDays}d ago`;
  }
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/**
 * Parses sender display name from "Name <email@domain.com>" or "email@domain.com".
 */
function parseSender(senderString) {
  if (!senderString) return { name: "Unknown Sender", address: "" };
  const match = senderString.match(/^(.*?)\s*<(.+?)>$/);
  if (match) {
    return {
      name: match[1].replace(/^["']|["']$/g, "").trim() || match[2],
      address: match[2].trim(),
    };
  }
  return { name: senderString.trim(), address: senderString.trim() };
}

export default function ReplyThreadCard({
  thread,
  onOpenDraftModal,
  onDismiss,
  isDismissing = false,
}) {
  const urgency = URGENCY_CONFIG[thread.urgency] || URGENCY_CONFIG.FLEXIBLE;
  const draft = thread.draft;
  const email = thread.latestEmail || {};
  const sender = useMemo(() => parseSender(email.sender), [email.sender]);
  const timeDisplay = useMemo(
    () => formatTimeAgo(thread.lastInboundAt || email.receivedAt),
    [thread.lastInboundAt, email.receivedAt]
  );

  const draftStatus = draft?.status;
  const isGenerating = draftStatus === "GENERATING";
  const isGenerated = draftStatus === "GENERATED";
  const isSavedToGmail = draftStatus === "SAVED_TO_GMAIL";
  const isFailed = draftStatus === "FAILED";

  return (
    <article
      aria-labelledby={`thread-subject-${thread.threadId}`}
      className="card-ambient relative flex flex-col justify-between p-5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-primary)] hover:border-[var(--border-strong)] transition-colors duration-150"
    >
      <div>
        {/* Header: Urgency & Metadata */}
        <div className="flex items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold uppercase tracking-wider border ${urgency.badgeClass}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${urgency.dotClass}`} aria-hidden="true" />
              {urgency.label}
            </span>

            {/* Draft Status Badges */}
            {isGenerating && (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-medium bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 animate-pulse">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                Generating draft
              </span>
            )}

            {isGenerated && (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Draft ready
              </span>
            )}

            {isSavedToGmail && (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-medium bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Saved to Gmail
              </span>
            )}

            {isFailed && (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-medium bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20">
                <AlertCircle className="w-3.5 h-3.5" />
                Draft failed
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)] shrink-0">
            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
            <time dateTime={thread.lastInboundAt}>{timeDisplay}</time>
          </div>
        </div>

        {/* Sender details */}
        <div className="mb-2">
          <span className="font-semibold text-sm text-[var(--text-primary)]">
            {sender.name}
          </span>
          {sender.address && sender.address !== sender.name && (
            <span className="text-xs text-[var(--text-muted)] ml-2 font-mono">
              &lt;{sender.address}&gt;
            </span>
          )}
        </div>

        {/* Subject */}
        <h3
          id={`thread-subject-${thread.threadId}`}
          className="font-display font-medium text-base text-[var(--text-primary)] mb-2 line-clamp-1 leading-snug"
        >
          {email.subject || draft?.subject || "(No subject)"}
        </h3>

        {/* Snippet / Excerpt */}
        <p className="text-xs text-[var(--text-secondary)] line-clamp-2 leading-relaxed mb-4">
          {email.snippet || "No preview snippet available."}
        </p>

        {/* Key Points Addressed Preview (if generated draft exists) */}
        {isGenerated && Array.isArray(draft?.keyPoints) && draft.keyPoints.length > 0 && (
          <div className="mb-4 p-2.5 rounded bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
              Key points addressed
            </p>
            <ul className="text-xs text-[var(--text-secondary)] space-y-0.5 list-disc list-inside">
              {draft.keyPoints.slice(0, 3).map((pt, idx) => (
                <li key={idx} className="truncate">
                  {pt}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Action Footer */}
      <div className="flex items-center justify-between pt-3 border-t border-[var(--border-subtle)] mt-2 gap-2">
        <button
          type="button"
          onClick={() => onDismiss(thread.threadId)}
          disabled={isDismissing}
          aria-label={`Dismiss thread ${email.subject || thread.threadId}`}
          className="btn-secondary touch-target min-h-[44px] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-secondary)] rounded transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <Archive className="w-4 h-4" />
          <span>Dismiss</span>
        </button>

        <div className="flex items-center gap-2">
          {isSavedToGmail ? (
            <a
              href="https://mail.google.com/mail/u/0/#drafts"
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary touch-target min-h-[44px] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] rounded transition-colors inline-flex items-center gap-1.5"
            >
              <span>Open in Gmail</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          ) : null}

          <button
            type="button"
            onClick={() => onOpenDraftModal(thread)}
            aria-label={`${isGenerated ? "Review" : "Draft"} reply for ${email.subject || "thread"}`}
            className="btn-primary touch-target min-h-[44px] px-4 py-2 text-xs font-semibold text-white bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] rounded transition-colors inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
          >
            <FileEdit className="w-4 h-4" />
            <span>{isGenerated ? "Review draft" : isGenerating ? "View generation" : "Draft reply"}</span>
          </button>
        </div>
      </div>
    </article>
  );
}

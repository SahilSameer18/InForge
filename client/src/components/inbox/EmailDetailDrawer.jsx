import { useEffect, useState, useCallback, useId, useMemo, useRef } from "react";
import DOMPurify from "dompurify";
import {
  X,
  Calendar,
  Copy,
  Check,
  Lock,
  Archive,
  AlertTriangle,
  MailCheck,
} from "lucide-react";
import emailsApi from "../../api/emails.api.js";
import { extractError } from "../../hooks/useAuth.js";
import { SkeletonDrawer } from "../ui/Skeleton.jsx";
import Badge from "../ui/Badge.jsx";
import Button from "../ui/Button.jsx";
import UnsubscribeModal from "./UnsubscribeModal.jsx";


// Configure DOMPurify to safely open external links in a new tab without opener leakage
DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName === "A") {
    node.setAttribute("target", "_blank");
    node.setAttribute("rel", "noopener noreferrer");
  }
});

/**
 * Formats ISO timestamps into human-readable monospace date strings.
 */
function formatHeaderDate(dateString) {
  if (!dateString) return "Unknown Date";
  const d = new Date(dateString);
  if (isNaN(d.getTime())) return "Unknown Date";
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Computes a sender avatar letter.
 */
function getInitials(name, email) {
  const source = (name || email || "?").trim();
  return source.charAt(0).toUpperCase();
}

/**
 * Inner Drawer Workspace.
 * Automatically mounts when an email is opened and unmounts on close,
 * ensuring streamed body payloads are purged immediately from memory.
 */
function EmailDetailContent({
  email,
  titleId,
  onClose,
  onArchive,
}) {
  const [bodyData, setBodyData] = useState(null);
  const [loadingBody, setLoadingBody] = useState(true);
  const [bodyError, setBodyError] = useState(null);
  const [copiedId, setCopiedId] = useState(false);
  const [showHeaders, setShowHeaders] = useState(false);
  const [showUnsubModal, setShowUnsubModal] = useState(false);

  // Securely sanitize streamed HTML using DOMPurify
  const rawHtml = bodyData?.html;
  const sanitizedHtml = useMemo(() => {
    if (!rawHtml) return null;
    return DOMPurify.sanitize(rawHtml, {
      USE_PROFILES: { html: true },
      ADD_ATTR: ["target"],
    });
  }, [rawHtml]);

  // Live in-memory body proxying (Zero DB Persistence)
  useEffect(() => {
    let isMounted = true;
    const controller = new AbortController();

    emailsApi.getEmailBody(email.id, controller.signal)
      .then((res) => {
        if (!isMounted) return;
        setBodyData(res);
        setBodyError(null);
      })
      .catch((err) => {
        if (!isMounted) return;
        if (err?.name === "CanceledError" || err?.name === "AbortError") return;
        setBodyError(extractError(err, "Failed to stream message body."));
      })
      .finally(() => {
        if (isMounted) setLoadingBody(false);
      });

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [email.id]);

  const handleCopyId = () => {
    if (!email?.id) return;
    navigator.clipboard?.writeText(email.id);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  return (
    <>
      {/* Mobile Drag Indicator */}
      <div className="xl:hidden w-full flex justify-center pt-3 pb-1" aria-hidden="true">
        <div className="w-12 h-1.5 rounded-full bg-[var(--border-strong)] opacity-60" />
      </div>

      {/* Drawer Header Toolbar */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)]/70">
        <div className="flex items-center gap-2">
          <Badge
            category={email.category}
            protectedCategory={email.protectedCategory}
            isProtected={email.isProtected}
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close message details"
            className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] transition-colors touch-target stamp-press"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Scrollable Content Workspace */}
      <div className="flex-1 overflow-y-auto p-6 space-y-6">
        {/* Sender & Security Identity Card */}
        <div className="panel p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] flex items-center justify-center font-display font-bold text-sm text-[var(--text-primary)] shrink-0">
                {getInitials(email.sender, email.senderDomain)}
              </div>

              <div className="min-w-0">
                <h3 className="font-display font-medium text-sm text-[var(--text-primary)] truncate">
                  {email.sender || "Unknown Sender"}
                </h3>
                <p className="font-mono text-xs text-[var(--text-muted)] truncate">
                  {email.senderDomain ? `@${email.senderDomain}` : ""}
                </p>
              </div>
            </div>

            {/* Trust Score Badge */}
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--bg-primary)] border border-[var(--border-subtle)] shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--brass)]" />
              <span className="font-mono text-xs font-medium text-[var(--text-secondary)]">
                {typeof email.senderProfile?.trustScore === "number" && email.senderProfile.totalReceived > 0
                  ? `Trust ${Math.round(email.senderProfile.trustScore * 100)}%`
                  : "No history yet"}
              </span>
            </div>
          </div>

          {/* Date */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <div className="flex items-center gap-1 text-xs font-mono text-[var(--text-muted)] ml-auto">
              <Calendar className="w-3 h-3 text-[var(--text-muted)]" />
              <span>{formatHeaderDate(email.receivedAt)}</span>
            </div>
          </div>
        </div>

        {/* Subject Line Headline */}
        <div className="space-y-1">
          <h2
            id={titleId}
            className="font-display text-xl font-semibold text-[var(--text-primary)] leading-tight tracking-tight"
          >
            {email.subject || "(No Subject)"}
          </h2>
          <p className="font-mono text-xs text-[var(--text-muted)] truncate">
            ID: {email.id}
          </p>
        </div>

        {/* Security & Header Inspection Collapsible */}
        <div className="border border-[var(--border-subtle)] rounded-lg overflow-hidden text-xs">
          <button
            type="button"
            onClick={() => setShowHeaders(!showHeaders)}
            className="w-full px-3 py-2 bg-[var(--bg-secondary)] text-[var(--text-secondary)] font-mono text-xs flex items-center justify-between hover:bg-[var(--bg-tertiary)] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-[var(--steel)]" />
              <span>Security Inspection & Headers</span>
            </span>
            <span className="text-xs">{showHeaders ? "Hide" : "Show"}</span>
          </button>

          {showHeaders && (
            <div className="p-3 bg-[var(--bg-primary)] space-y-2 font-mono text-xs text-[var(--text-secondary)] border-t border-[var(--border-subtle)] break-all">
              <div><strong className="text-[var(--text-primary)]">Sender Domain:</strong> {email.senderDomain || "N/A"}</div>
              <div><strong className="text-[var(--text-primary)]">Protection Invariant:</strong> {email.isProtected ? "ACTIVE (Deterministic Rule 1)" : "STANDARD"}</div>
              <div><strong className="text-[var(--text-primary)]">Subcategory:</strong> {email.protectedCategory || "NONE"}</div>
              <div className="flex items-center justify-between gap-2">
                <div><strong className="text-[var(--text-primary)]">Message ID:</strong> {email.id}</div>
                <button
                  type="button"
                  onClick={handleCopyId}
                  className="px-2 py-0.5 rounded text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-secondary)] border border-[var(--border-subtle)] inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  {copiedId ? <Check className="w-3 h-3 text-[var(--steel)]" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedId ? "Copied" : "Copy"}</span>
                </button>
              </div>
              <div><strong className="text-[var(--text-primary)]">Gmail Thread ID:</strong> {email.threadId || "N/A"}</div>
            </div>
          )}
        </div>

        {/* Email Body Workspace with Luxury Custom Skeletons */}
        <div className="pt-2">
          {loadingBody ? (
            <SkeletonDrawer
              message="Streaming encrypted body in-memory..."
              subMessage="Zero database persistence active"
            />
          ) : bodyError ? (
            <div className="p-4 rounded-xl bg-[var(--rust-subtle)] border border-[var(--rust)] text-[var(--rust)] space-y-2">
              <div className="flex items-center gap-2 font-display font-medium text-sm">
                <AlertTriangle className="w-4 h-4" />
                <span>Streaming Interruption</span>
              </div>
              <p className="text-xs">{bodyError}</p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setLoadingBody(true);
                  emailsApi
                    .getEmailBody(email.id)
                    .then((res) => {
                      setBodyData(res);
                      setBodyError(null);
                    })
                    .catch((err) => setBodyError(extractError(err)))
                    .finally(() => setLoadingBody(false));
                }}
              >
                Retry Stream
              </Button>
            </div>
          ) : (
            <div className="prose prose-sm max-w-none text-[var(--text-primary)] bg-[var(--bg-secondary)]/30 p-4 rounded-xl border border-[var(--border-subtle)] leading-relaxed">
              {sanitizedHtml ? (
                <div
                  dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
                  className="email-body-rendered overflow-x-auto text-sm space-y-2"
                />
              ) : (
                <pre className="whitespace-pre-wrap font-body text-sm text-[var(--text-secondary)] font-normal">
                  {bodyData?.text || bodyData?.snippet || email.snippet || "No body content available."}
                </pre>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Quick Action Footer Bar */}
      <div className="p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] border-t border-[var(--border-subtle)] bg-[var(--bg-secondary)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onArchive?.(email.id)}
          >
            <Archive className="w-3.5 h-3.5" />
            <span>Archive</span>
          </Button>

          {email.hasUnsubscribe && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowUnsubModal(true)}
            >
              <MailCheck className="w-3.5 h-3.5 text-[var(--rust)]" />
              <span>Unsubscribe</span>
            </Button>
          )}
        </div>

        <Button variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>

      {showUnsubModal && (
        <UnsubscribeModal
          isOpen={showUnsubModal}
          onClose={() => setShowUnsubModal(false)}
          email={email}
        />
      )}
    </>
  );
}

/**
 * Adaptive Email Detail Drawer.
 * Reflows between a 480px desktop right slide-over panel and a mobile bottom sheet.
 * Fetches and streams sanitized email bodies live in memory with ZERO database persistence.
 */
export function EmailDetailDrawer({
  email,
  isOpen,
  onClose,
  onArchive,
}) {
  const titleId = useId();
  const panelRef = useRef(null);

  // Move focus into the drawer on open and give it back to the opener on close
  useEffect(() => {
    if (!isOpen) return undefined;
    const opener = document.activeElement;
    panelRef.current?.focus();
    return () => {
      if (opener && typeof opener.focus === "function" && document.contains(opener)) opener.focus();
    };
  }, [isOpen]);

  // Escape closes; Tab stays inside the drawer
  const handleKeyDown = useCallback(
    (e) => {
      if (!isOpen) return;
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.key !== "Tab" || !panelRef.current) return;
      const panel = panelRef.current;
      // A nested dialog (e.g. unsubscribe) manages its own focus
      if (!panel.contains(document.activeElement) && document.activeElement !== document.body) return;
      const focusable = panel.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    },
    [isOpen, onClose]
  );

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleKeyDown]);

  // Lock body scroll on mobile while open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isOpen]);

  if (!isOpen || !email) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-50 flex justify-end"
    >
      {/* Dimmed Backdrop */}
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-xs transition-opacity animate-in fade-in duration-200"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Adaptive Drawer Panel */}
      <aside
        ref={panelRef}
        tabIndex={-1}
        className="relative z-10 focus:outline-none w-full xl:w-[480px] bg-[var(--bg-primary)] border-l border-[var(--border-subtle)] shadow-2xl flex flex-col h-full max-xl:fixed max-xl:inset-x-0 max-xl:bottom-0 max-xl:max-h-[92vh] max-xl:rounded-t-2xl overflow-hidden animate-in slide-in-from-right-full max-xl:slide-in-from-bottom-full duration-200"
        style={{ transitionTimingFunction: "var(--ease-drawer)" }}
      >
        <EmailDetailContent
          email={email}
          titleId={titleId}
          onClose={onClose}
          onArchive={onArchive}
        />
      </aside>
    </div>
  );
}

export default EmailDetailDrawer;

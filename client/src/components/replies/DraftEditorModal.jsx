import { useState, useEffect, useRef, useCallback } from "react";
import {
  X,
  RefreshCw,
  ExternalLink,
  Check,
  AlertCircle,
  FileCheck,
  ShieldCheck,
} from "lucide-react";
import {
  generateReplyDraft,
  saveDraftToGmail,
  getReplyThreadDetail,
  dismissReplyThread,
} from "../../api/replies.api.js";

const TONES = [
  { id: "PROFESSIONAL", label: "Professional", desc: "Balanced & respectful" },
  { id: "DIRECT", label: "Direct", desc: "Concise & action-first" },
  { id: "CASUAL", label: "Casual", desc: "Warm & conversational" },
  { id: "FORMAL", label: "Formal", desc: "Corporate & structured" },
];

export default function DraftEditorModal({
  isOpen,
  thread,
  onClose,
  onThreadUpdated,
}) {
  const modalRef = useRef(null);
  const previouslyFocusedRef = useRef(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  const initialDraft = thread?.draft;
  const [tone, setTone] = useState(() => initialDraft?.tone || "PROFESSIONAL");
  const [subject, setSubject] = useState(
    () => initialDraft?.subject || (thread?.latestEmail?.subject ? `Re: ${thread.latestEmail.subject}` : "")
  );
  const [body, setBody] = useState(() => initialDraft?.body || "");
  const [status, setStatus] = useState(() => initialDraft?.status || "IDLE");
  const [keyPoints, setKeyPoints] = useState(() => initialDraft?.keyPoints || []);
  const [confidence, setConfidence] = useState(() => initialDraft?.confidence || 0);

  const [isSaving, setIsSaving] = useState(false);
  const [isDismissing, setIsDismissing] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);

  // WAI-ARIA Focus Trap & Escape key handling
  useEffect(() => {
    if (!isOpen) return;

    previouslyFocusedRef.current = document.activeElement;
    const modalElement = modalRef.current;
    if (modalElement) {
      const focusable = modalElement.querySelectorAll(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (focusable.length > 0) {
        focusable[0].focus();
      }
    }

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current?.();
        return;
      }

      if (e.key === "Tab" && modalElement) {
        const focusable = Array.from(
          modalElement.querySelectorAll(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusable.length === 0) return;

        const first = focusable[0];
        const last = focusable[focusable.length - 1];

        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (previouslyFocusedRef.current && typeof previouslyFocusedRef.current.focus === "function") {
        previouslyFocusedRef.current.focus();
      }
    };
  }, [isOpen]);

  // Polling for draft generation. Each poll run has an id; closing the modal, unmounting, or starting a
  // new run bumps the id so an old run stops instead of updating state after it is no longer wanted.
  const pollIdRef = useRef(0);
  const onThreadUpdatedRef = useRef(onThreadUpdated);
  useEffect(() => {
    onThreadUpdatedRef.current = onThreadUpdated;
  });

  const startPolling = useCallback(async (threadId) => {
    const runId = ++pollIdRef.current;
    const isCurrent = () => pollIdRef.current === runId;
    const startTime = Date.now();
    const MAX_TIMEOUT_MS = 35000;
    let delay = 2000;

    while (isCurrent() && Date.now() - startTime < MAX_TIMEOUT_MS) {
      await new Promise((r) => setTimeout(r, delay));
      if (!isCurrent()) return;

      try {
        const updatedThread = await getReplyThreadDetail(threadId);
        if (!isCurrent()) return;

        const d = updatedThread?.draft;
        if (d?.status === "GENERATED") {
          setStatus("GENERATED");
          setSubject(d.subject || "");
          setBody(d.body || "");
          setKeyPoints(Array.isArray(d.keyPoints) ? d.keyPoints : []);
          setConfidence(d.confidence || 0);
          onThreadUpdatedRef.current?.(updatedThread);
          return;
        }

        if (d?.status === "FAILED") {
          setStatus("FAILED");
          setErrorMessage(
            d.failureCode === "DAILY_CAP_EXCEEDED"
              ? "Daily draft limit reached. You can still write and save your reply manually."
              : "AI draft generation failed. Please retry or adjust tone."
          );
          onThreadUpdatedRef.current?.(updatedThread);
          return;
        }

        // Back off polling slightly up to 4s max
        delay = Math.min(delay + 500, 4000);
      } catch (err) {
        // Transient poll errors don't stop the loop unless timed out
        console.warn("[DraftEditorModal] Polling error:", err.message);
      }
    }

    if (isCurrent()) {
      setStatus("FAILED");
      setErrorMessage("Generation timed out. The worker might be busy. Please retry.");
    }
  }, []);

  // Stop any running poll when the modal goes away
  useEffect(() => {
    const pollId = pollIdRef;
    return () => {
      pollId.current += 1;
    };
  }, []);

  // Opened on a draft that is still generating (e.g. the modal was closed mid-generation): resume polling
  useEffect(() => {
    if (initialDraft?.status !== "GENERATING" || !thread?.threadId) return undefined;
    const timer = setTimeout(() => startPolling(thread.threadId), 0);
    return () => clearTimeout(timer);
    // Runs once per modal instance (the page keys the modal by thread)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Trigger generation or regeneration
  const handleGenerate = async (selectedTone = tone) => {
    if (!thread) return;
    setStatus("GENERATING");
    setErrorMessage(null);

    try {
      await generateReplyDraft(thread.threadId, {
        tone: selectedTone,
      });
      startPolling(thread.threadId);
    } catch (err) {
      pollIdRef.current += 1;
      setStatus("FAILED");
      const msg = err.response?.data?.message || err.message || "Failed to start draft generation.";
      setErrorMessage(msg);
    }
  };

  // Save draft to native Gmail Drafts
  const handleSaveToGmail = async () => {
    if (!thread) return;
    setIsSaving(true);
    setErrorMessage(null);

    try {
      const result = await saveDraftToGmail(thread.threadId, {
        subject,
        body,
      });

      setIsSaving(false);
      setStatus("SAVED_TO_GMAIL");

      if (typeof onThreadUpdated === "function") {
        onThreadUpdated({
          ...thread,
          draft: {
            ...(thread.draft || {}),
            status: "SAVED_TO_GMAIL",
            subject,
            body: "", // Zero-persistence: cleared in DB
            gmailDraftId: result.gmailDraftId,
          },
        });
      }
    } catch (err) {
      setIsSaving(false);
      const msg = err.response?.data?.message || err.message || "Failed to save draft to Gmail.";
      setErrorMessage(msg);
    }
  };

  // Dismiss reply thread
  const handleDismiss = async () => {
    if (!thread) return;
    setIsDismissing(true);
    setErrorMessage(null);

    try {
      await dismissReplyThread(thread.threadId);
      setIsDismissing(false);
      onClose();
      if (typeof onThreadUpdated === "function") {
        onThreadUpdated({
          ...thread,
          state: "DISMISSED",
        });
      }
    } catch (err) {
      setIsDismissing(false);
      const msg = err.response?.data?.message || err.message || "Failed to dismiss thread.";
      setErrorMessage(msg);
    }
  };

  if (!isOpen || !thread) return null;

  const isGenerating = status === "GENERATING";
  const isSaved = status === "SAVED_TO_GMAIL";
  const email = thread.latestEmail || {};

  return (
    <div
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isGenerating && !isSaving) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs overflow-y-auto animate-fade-in"
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="draft-modal-title"
        aria-describedby="draft-modal-desc"
        className="card-ambient relative w-full max-w-2xl bg-[var(--bg-primary)] border border-[var(--border-subtle)] rounded-xl shadow-2xl overflow-hidden flex flex-col my-8"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between p-5 border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)]">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded bg-[var(--accent-primary-subtle)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
              <FileCheck className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="draft-modal-title"
                className="font-display font-medium text-lg text-[var(--text-primary)]"
              >
                Reply draft
              </h2>
              <p id="draft-modal-desc" className="text-xs text-[var(--text-secondary)]">
                Review and refine your draft. Save directly to your Gmail Drafts.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="touch-target p-2 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5 overflow-y-auto max-h-[calc(85vh-160px)]">
          {/* Thread Context Summary */}
          <div className="p-3.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span className="font-semibold uppercase tracking-wider">Replying to</span>
              <span>{email.sender || "Unknown Sender"}</span>
            </div>
            <p className="font-medium text-sm text-[var(--text-primary)] line-clamp-1">
              {email.subject || "(No subject)"}
            </p>
            {email.snippet && (
              <p className="text-xs text-[var(--text-secondary)] line-clamp-2 italic">
                &ldquo;{email.snippet}&rdquo;
              </p>
            )}
          </div>

          {/* Tone Selector Chips */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
              Draft Tone
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {TONES.map((t) => {
                const isSelected = tone === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setTone(t.id);
                      if (status === "GENERATED" || status === "IDLE") {
                        handleGenerate(t.id);
                      }
                    }}
                    disabled={isGenerating || isSaving}
                    className={`touch-target flex flex-col items-start p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                      isSelected
                        ? "border-[var(--accent-primary)] bg-[var(--accent-primary-subtle)] text-[var(--accent-primary)] shadow-xs"
                        : "border-[var(--border-subtle)] bg-[var(--bg-primary)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <span className="text-xs font-semibold">{t.label}</span>
                    <span className="text-xs text-[var(--text-muted)] line-clamp-1">{t.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Generation State Banner */}
          {isGenerating && (
            <div className="p-4 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-400 flex items-center gap-3 animate-pulse">
              <RefreshCw className="w-5 h-5 animate-spin shrink-0" />
              <div className="text-xs">
                <p className="font-semibold">Writing a draft with Gemini...</p>
                <p className="text-amber-600 dark:text-amber-300">
                  This usually takes a few seconds.
                </p>
              </div>
            </div>
          )}

          {/* Error Banner */}
          {errorMessage && (
            <div className="p-4 rounded-lg bg-red-500/10 border border-red-500/20 text-red-700 dark:text-red-400 flex items-start gap-3">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <div className="flex-1 text-xs">
                <p className="font-semibold">Draft Error</p>
                <p className="mt-0.5">{errorMessage}</p>
                <button
                  type="button"
                  onClick={() => handleGenerate(tone)}
                  className="mt-2 text-xs font-semibold underline hover:no-underline cursor-pointer"
                >
                  Retry generation
                </button>
              </div>
            </div>
          )}

          {/* Saved Banner */}
          {isSaved && (
            <div className="p-4 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-400 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs">
                <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                <span className="font-semibold">Draft is in your Gmail Drafts.</span>
              </div>
              <a
                href="https://mail.google.com/mail/u/0/#drafts"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400 underline hover:no-underline"
              >
                <span>Open Gmail</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          )}

          {/* Key Points Addressed (if present) */}
          {Array.isArray(keyPoints) && keyPoints.length > 0 && (
            <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Key Points Addressed
                </span>
                {confidence > 0 && (
                  <span className="text-xs text-[var(--text-muted)] font-mono">
                    {Math.round(confidence * 100)}% confidence
                  </span>
                )}
              </div>
              <ul className="text-xs text-[var(--text-secondary)] space-y-1 list-disc list-inside">
                {keyPoints.map((pt, idx) => (
                  <li key={idx}>{pt}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Subject Field */}
          <div>
            <label
              htmlFor="draft-subject"
              className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5"
            >
              Subject
            </label>
            <input
              id="draft-subject"
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              disabled={isGenerating || isSaving}
              placeholder="Draft subject..."
              className="w-full px-3.5 py-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-primary)] text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-hidden focus:border-[var(--accent-primary)] focus:ring-1 focus:ring-[var(--accent-primary)] transition-colors disabled:opacity-50"
            />
          </div>

          {/* Body Field */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="draft-body"
                className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]"
              >
                Draft Body
              </label>
              {status === "GENERATED" && (
                <button
                  type="button"
                  onClick={() => handleGenerate(tone)}
                  disabled={isGenerating || isSaving}
                  className="text-xs font-medium text-[var(--accent-primary)] hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Regenerate</span>
                </button>
              )}
            </div>

            <textarea
              id="draft-body"
              rows={8}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              disabled={isGenerating || isSaving}
              placeholder={
                isGenerating
                  ? "Generating reply draft..."
                  : "Write or edit the reply draft here..."
              }
              className="w-full p-3.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-primary)] text-sm text-[var(--text-primary)] font-sans leading-relaxed placeholder-[var(--text-muted)] focus:outline-hidden focus:border-[var(--accent-primary)] focus:ring-1 focus:ring-[var(--accent-primary)] transition-colors resize-y disabled:opacity-50 min-h-[160px]"
            />
          </div>

          {/* Explicit Rule 7 Non-Negotiable Invariant Guarantee */}
          <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] flex items-center gap-2.5 text-xs text-[var(--text-secondary)]">
            <ShieldCheck className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
            <p>
              <strong className="text-[var(--text-primary)]">Safety Guarantee:</strong> InForge never sends — you send it from Gmail. Saving pushes this draft directly to your native Gmail Drafts folder.
            </p>
          </div>
        </div>

        {/* Modal Footer Actions */}
        <div className="flex flex-col sm:flex-row items-center justify-between p-5 border-t border-[var(--border-subtle)] bg-[var(--bg-secondary)] gap-3">
          <button
            type="button"
            onClick={handleDismiss}
            disabled={isDismissing || isSaving || isGenerating}
            className="w-full sm:w-auto touch-target min-h-[44px] px-4 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            {isDismissing ? "Dismissing..." : "Dismiss thread"}
          </button>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving || isGenerating}
              className="w-full sm:w-auto touch-target min-h-[44px] px-4 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] rounded-lg transition-colors cursor-pointer"
            >
              Cancel
            </button>

            {status === "IDLE" || status === "FAILED" ? (
              <button
                type="button"
                onClick={() => handleGenerate(tone)}
                disabled={isGenerating || isSaving}
                className="w-full sm:w-auto btn-primary touch-target min-h-[44px] px-5 py-2 text-xs font-semibold text-white bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] rounded-lg transition-colors inline-flex items-center justify-center gap-2 cursor-pointer shadow-sm disabled:opacity-50"
              >
                <RefreshCw className={`w-4 h-4 ${isGenerating ? "animate-spin" : ""}`} />
                <span>{isGenerating ? "Generating..." : "Generate AI draft"}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSaveToGmail}
                disabled={isSaving || isGenerating || !body.trim()}
                className="w-full sm:w-auto btn-primary touch-target min-h-[44px] px-5 py-2 text-xs font-semibold text-white bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] rounded-lg transition-colors inline-flex items-center justify-center gap-2 cursor-pointer shadow-sm disabled:opacity-50"
              >
                {isSaving ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <FileCheck className="w-4 h-4" />
                )}
                <span>{isSaving ? "Saving to Gmail..." : "Save to Gmail Drafts"}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

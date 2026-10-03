import { useEffect, useRef, useState, useId } from "react";
import {
  X,
  MailCheck,
  ShieldCheck,
  ExternalLink,
  Mail,
  AlertCircle,
  Loader2,
  CheckCircle2,
} from "lucide-react";
import Button from "../ui/Button.jsx";
import {
  getUnsubscribeOptions,
  confirmUnsubscribe,
} from "../../api/unsubscribe.api.js";
import { extractError } from "../../hooks/useAuth.js";

/**
 * Component: UnsubscribeModal.jsx
 *
 * Confirmed Unsubscribe Assistant Modal.
 * Detects RFC 2369 & RFC 8058 headers and executes background unsubscription.
 */
export default function UnsubscribeModal({
  isOpen,
  onClose,
  email,
  onSuccess,
}) {
  const modalRef = useRef(null);
  const titleId = useId();
  const descId = useId();

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [options, setOptions] = useState(null);
  const [error, setError] = useState(null);
  const [successResult, setSuccessResult] = useState(null);

  // Load unsubscription options from backend
  useEffect(() => {
    if (!isOpen || !email?.id) return;

    // No synchronous state resets here: the modal is mounted fresh on every open (the parent renders it
    // conditionally), so loading/error/successResult already start in their initial values. Only
    // async callbacks below call setState, which is what effects are meant for.
    const controller = new AbortController();

    getUnsubscribeOptions(email.id, controller.signal)
      .then((data) => {
        setOptions(data);
      })
      .catch((err) => {
        if (err?.name === "CanceledError" || err?.name === "AbortError") return;
        setError(extractError(err, "Failed to inspect email unsubscription options."));
      })
      .finally(() => {
        setLoading(false);
      });

    return () => controller.abort();
  }, [isOpen, email?.id]);

  // Lock background scroll, ESC key dismissal, and Focus Trap
  useEffect(() => {
    if (!isOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e) => {
      if (e.key === "Escape" && !submitting) {
        onClose();
        return;
      }

      if (e.key === "Tab" && modalRef.current) {
        const focusableElements = modalRef.current.querySelectorAll(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (focusableElements.length === 0) return;

        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        if (e.shiftKey) {
          if (document.activeElement === firstElement) {
            lastElement.focus();
            e.preventDefault();
          }
        } else {
          if (document.activeElement === lastElement) {
            firstElement.focus();
            e.preventDefault();
          }
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose, submitting]);

  if (!isOpen) return null;

  const handleConfirm = async () => {
    if (!email?.id) return;

    const mechanism = options?.options?.preferredMechanism;
    if (!mechanism) {
      setError("This email does not offer a safe automated unsubscribe option.");
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const result = await confirmUnsubscribe(email.id, mechanism);
      setSuccessResult(result);
      if (onSuccess) {
        onSuccess(result);
      }
      setTimeout(() => {
        onClose();
      }, 1400);
    } catch (err) {
      setError(extractError(err, "Failed to confirm unsubscription."));
    } finally {
      setSubmitting(false);
    }
  };

  const preferredMechanism = options?.options?.preferredMechanism || null;
  const alreadyUnsubscribed =
    options?.existingRequest?.status === "EXECUTED" || Boolean(successResult?.alreadyExecuted);
  const canConfirm = Boolean(preferredMechanism) && !alreadyUnsubscribed;

  const detectedMechanism = !preferredMechanism
    ? "No safe option detected"
    : options?.options?.isOneClick
    ? "RFC 8058 One-Click Header"
    : preferredMechanism === "MAILTO"
    ? "Automated Mailto Dispatch"
    : "RFC 2369 Direct Link";

  // Show WHERE the request will go so the user's confirmation is informed (host only, never the full tokenised URL).
  const destination =
    preferredMechanism === "MAILTO"
      ? options?.options?.mailtoRecipient
      : options?.options?.httpHost;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descId}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/70 backdrop-blur-sm animate-fade-in"
    >
      <div
        ref={modalRef}
        className="w-full max-w-lg rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-subtle)] bg-[var(--bg-primary)]/50">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[var(--rust)]/10 text-[var(--rust)] flex items-center justify-center">
              <MailCheck className="w-4 h-4" />
            </div>
            <div>
              <h2 id={titleId} className="font-display font-semibold text-base text-[var(--text-primary)]">
                Confirmed Unsubscribe Assistant
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                RFC 2369 / RFC 8058 Automated Delivery
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close unsubscription dialog"
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] transition-colors touch-target stamp-press"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5 overflow-y-auto flex-1">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center space-y-3">
              <Loader2 className="w-8 h-8 text-[var(--steel)] animate-spin" />
              <p className="font-mono text-xs text-[var(--text-secondary)]">
                Inspecting RFC 2369 newsletter headers...
              </p>
            </div>
          ) : successResult ? (
            <div className="py-8 flex flex-col items-center justify-center text-center space-y-3 animate-fade-in">
              <div className="w-12 h-12 rounded-full bg-[var(--steel)]/10 text-[var(--steel)] flex items-center justify-center">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h3 className="font-display font-semibold text-base text-[var(--text-primary)]">
                {successResult?.alreadyExecuted ? "Already Unsubscribed" : "Unsubscription Queued!"}
              </h3>
              <p className="text-xs text-[var(--text-secondary)] max-w-sm">
                {successResult?.alreadyExecuted
                  ? "This sender was already unsubscribed earlier."
                  : "InForge has dispatched this unsubscription job to the background worker queue."}
              </p>
            </div>
          ) : (
            <>
              <p id={descId} className="text-xs text-[var(--text-secondary)] leading-relaxed">
                Confirming will instruct InForge background workers to securely dispatch an unsubscription command to the sender.
              </p>

              {/* Target Details Card */}
              <div className="panel p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)]/60 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--text-muted)]">Sender:</span>
                  <span className="font-medium text-[var(--text-primary)] truncate max-w-[280px]">
                    {email.sender || options?.sender || "Unknown Sender"}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--text-muted)]">Domain:</span>
                  <span className="font-mono text-[var(--text-secondary)]">
                    {email.senderDomain || options?.senderDomain || "N/A"}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--text-muted)]">Mechanism:</span>
                  <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[var(--bg-tertiary)] text-[var(--text-primary)] border border-[var(--border-subtle)] flex items-center gap-1.5">
                    {preferredMechanism === "MAILTO" ? (
                      <Mail className="w-3 h-3 text-[var(--brass)]" />
                    ) : (
                      <ExternalLink className="w-3 h-3 text-[var(--steel)]" />
                    )}
                    {detectedMechanism}
                  </span>
                </div>
                {destination && (
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[var(--text-muted)]">Sends to:</span>
                    <span className="font-mono text-[11px] text-[var(--text-secondary)] truncate max-w-[280px]">
                      {destination}
                    </span>
                  </div>
                )}
              </div>

              {/* Safety & Audit Guarantee */}
              <div className="p-3 rounded-xl bg-[var(--bg-tertiary)]/50 border border-[var(--border-subtle)] flex items-start gap-2.5 text-xs text-[var(--text-secondary)]">
                <ShieldCheck className="w-4 h-4 text-[var(--steel)] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <span className="font-medium text-[var(--text-primary)]">Zero Client Lockup</span>
                  <p className="text-[11px] text-[var(--text-muted)] leading-normal">
                    This action is queued via BullMQ with bounded retry backoff. An immutable AuditLog entry will be created once executed.
                  </p>
                </div>
              </div>

              {!canConfirm && !error && (
                <div role="status" className="p-3 rounded-xl bg-[var(--bg-tertiary)]/60 border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
                  {alreadyUnsubscribed
                    ? "You have already unsubscribed from this sender."
                    : options?.options?.unavailable
                    ? "Gmail could not be reached to verify this email's unsubscribe options. Please try again later."
                    : "This sender did not provide a safe automated unsubscribe option (https link or mailto)."}
                </div>
              )}

              {error && (
                <div className="p-3 rounded-xl bg-[var(--rust)]/10 border border-[var(--rust)]/30 text-[var(--rust)] text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Modal Footer */}
        {!successResult && (
          <div className="px-6 py-4 border-t border-[var(--border-subtle)] bg-[var(--bg-primary)]/50 flex items-center justify-end gap-3">
            <Button
              variant="ghost"
              size="sm"
              onClick={onClose}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleConfirm}
              disabled={loading || submitting || !canConfirm}
            >
              {submitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Queueing...</span>
                </>
              ) : (
                <span>Confirm Unsubscribe</span>
              )}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

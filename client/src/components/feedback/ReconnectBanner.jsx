import { AlertTriangle, ArrowRight } from "lucide-react";
import { useAuth } from "../../hooks/useAuth.js";
import { authApi } from "../../api/auth.api.js";

/**
 * ReconnectBanner Component.
 * Global alert banner displayed across authenticated routes when an account's
 * OAuth token has expired or been revoked in Google Account settings (account.status === 'DISCONNECTED').
 * Consumes --rust palette with 1-click reconnect trigger.
 */
export default function ReconnectBanner({ className = "" }) {
  const { account } = useAuth();

  // Only render if the current active account is disconnected
  if (!account || account.status !== "DISCONNECTED") {
    return null;
  }

  const handleReconnect = () => {
    window.location.href = authApi.getGoogleAuthUrl();
  };

  return (
    <aside
      role="alert"
      aria-live="assertive"
      aria-label="Gmail connection lost"
      className={`w-full px-4 py-3 bg-[var(--rust-subtle)] border-b border-[var(--rust)]/30 text-[var(--rust)] transition-colors ${className}`}
    >
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        {/* Warning Details */}
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-[var(--rust)]/15 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4 h-4 text-[var(--rust)]" />
          </div>
          <div className="space-y-0.5 min-w-0">
            <p className="text-xs font-semibold text-[var(--text-primary)]">
              Gmail Connection Lost · Action Required
            </p>
            <p className="text-[11px] text-[var(--rust)]/90 leading-tight">
              Your OAuth refresh token has expired or was revoked. Mailbox sync and safety evaluations are currently paused.
            </p>
          </div>
        </div>

        {/* 1-Click Reconnect Trigger */}
        <button
          type="button"
          onClick={handleReconnect}
          className="touch-target stamp-press shrink-0 inline-flex items-center justify-center gap-2 px-3.5 py-1.5 rounded-lg bg-[var(--rust)] text-white text-xs font-medium hover:opacity-90 transition-opacity cursor-pointer shadow-xs"
        >
          <span>Reconnect Gmail</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </aside>
  );
}

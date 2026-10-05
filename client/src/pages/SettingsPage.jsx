import { useState } from "react";
import { SCOPE_LABEL, PERMISSIONS_SUMMARY } from "../constants/permissions.js";
import { useNavigate } from "react-router-dom";
import {
  ShieldCheck,
  Lock,
  Mail,
  Trash2,
  LogOut,
  AlertTriangle,
  Clock,
  CheckCircle2,
} from "lucide-react";
import { useAuth } from "../hooks/useAuth.js";
import { accountsApi } from "../api/accounts.api.js";
import { logout } from "../api/auth.api.js";
import Button from "../components/ui/Button.jsx";
import SenderTrustList from "../components/settings/SenderTrustList.jsx";

export default function SettingsPage() {
  const { user, account, accounts } = useAuth();
  const [isDeleting, setIsDeleting] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);
  const navigate = useNavigate();

  const activeAccount = account || accounts?.[0] || null;

  const handleDisconnect = async () => {
    if (!activeAccount?.id) return;
    try {
      setIsDeleting(true);
      setErrorMessage(null);
      await accountsApi.deleteAccount(activeAccount.id);
      await logout();
      navigate("/login", { replace: true });
    } catch (err) {
      setIsDeleting(false);
      setShowConfirm(false);
      setErrorMessage(err.response?.data?.message || "Failed to disconnect account. Please try again.");
    }
  };

  const handleLogout = async () => {
    try {
      setIsLoggingOut(true);
      await logout();
      navigate("/login", { replace: true });
    } catch {
      setIsLoggingOut(false);
      setErrorMessage("Failed to sign out. Please try again.");
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      {/* Page Header */}
      <div className="pb-4 border-b border-[var(--border-subtle)] space-y-1">
        <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[var(--text-primary)] tracking-tight">
          Account & Security Settings
        </h1>
        <p className="font-body text-xs sm:text-sm text-[var(--text-secondary)]">
          Manage your connected Gmail mailbox, cryptographic token state, and active sessions.
        </p>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-[var(--rust-subtle)] border border-[var(--rust)]/30 text-[var(--rust)] flex items-center justify-between text-xs"
        >
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="font-mono text-xs hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Connected Mailbox Section */}
      <section className="panel-raised p-6 sm:p-8 rounded-2xl border border-[var(--border-subtle)] space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-[var(--accent-primary)]" />
              <h2 className="font-display font-semibold text-base text-[var(--text-primary)]">
                Connected Mailbox
              </h2>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Authorized through Google OAuth 2.0. {PERMISSIONS_SUMMARY}
            </p>
          </div>

          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-xs font-mono text-[var(--steel)] shrink-0">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                activeAccount?.status === "CONNECTED"
                  ? "bg-emerald-400"
                  : "bg-[var(--rust)]"
              }`}
            />
            <span>{activeAccount?.status || "NOT CONNECTED"}</span>
          </div>
        </div>

        {/* Mailbox Details Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div className="p-3.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-1">
            <div className="text-xs font-mono text-[var(--text-muted)] uppercase tracking-wider">
              Email Address
            </div>
            <div className="text-sm font-medium text-[var(--text-primary)] font-body truncate">
              {activeAccount?.email || user?.email || "No account connected"}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-1">
            <div className="text-xs font-mono text-[var(--text-muted)] uppercase tracking-wider">
              Granted Scope
            </div>
            <div className="text-xs font-mono text-[var(--steel)] font-medium flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{SCOPE_LABEL}</span>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-1">
            <div className="text-xs font-mono text-[var(--text-muted)] uppercase tracking-wider">
              Token Cryptography
            </div>
            <div className="text-xs font-mono text-[var(--text-secondary)] flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-[var(--steel)]" />
              <span>AES-256-GCM Vault</span>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-1">
            <div className="text-xs font-mono text-[var(--text-muted)] uppercase tracking-wider">
              Last Mailbox Sync
            </div>
            <div className="text-xs font-mono text-[var(--text-secondary)] flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              <span>
                {activeAccount?.lastSyncedAt
                  ? new Date(activeAccount.lastSyncedAt).toLocaleString()
                  : "Sync ready"}
              </span>
            </div>
          </div>
        </div>

        {/* Disconnect Action & Confirm Dialog */}
        <div className="border-t border-[var(--border-subtle)] pt-5">
          {!showConfirm ? (
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-xs font-medium text-[var(--text-primary)]">
                  Disconnect Mailbox & Purge Tokens
                </div>
                <div className="text-xs text-[var(--text-muted)]">
                  Immediately revokes access and cascades deletion of all stored tokens and thread metadata.
                </div>
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowConfirm(true)}
                className="text-[var(--rust)] border-[var(--rust)]/30 hover:bg-[var(--rust-subtle)] shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Disconnect</span>
              </Button>
            </div>
          ) : (
            <div className="p-4 rounded-xl border border-[var(--rust)]/30 bg-[var(--rust-subtle)] space-y-3">
              <div className="flex items-start gap-2.5 text-xs text-[var(--rust)]">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold text-[var(--text-primary)]">
                    Confirm Mailbox Disconnection
                  </p>
                  <p className="leading-relaxed">
                    This will permanently delete your encrypted tokens from our database and purge all cached thread metadata. Are you sure you want to proceed?
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={handleDisconnect}
                  isLoading={isDeleting}
                  className="bg-[var(--rust)] hover:bg-[var(--rust)]/90 text-white"
                >
                  Yes, Disconnect & Purge
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowConfirm(false)}
                  disabled={isDeleting}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Sender Memory & Advisory Trust Section */}
      <SenderTrustList accountId={activeAccount?.id} />

      {/* Session & Security Section */}
      <section className="panel p-6 rounded-2xl border border-[var(--border-subtle)] space-y-4">
        <div className="flex items-center justify-between">
          <div className="space-y-0.5">
            <h2 className="font-display font-semibold text-sm text-[var(--text-primary)]">
              Active User Session
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Signed in as <code className="font-mono text-xs text-[var(--text-primary)]">{user?.email}</code>
            </p>
          </div>

          <Button
            variant="secondary"
            size="sm"
            onClick={handleLogout}
            isLoading={isLoggingOut}
            className="flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </Button>
        </div>
      </section>

      {/* Architecture Invariants Footnote */}
      <div className="pt-2 flex items-center justify-between text-xs text-[var(--text-muted)] font-mono">
        <div className="flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-[var(--steel)]" />
          <span>Zero-Persistence Enclave Invariant</span>
        </div>
        <span>InForge Core v1.0</span>
      </div>
    </div>
  );
}

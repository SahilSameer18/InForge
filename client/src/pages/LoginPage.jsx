import { useState, useEffect } from "react";
import { useNavigate, useLocation, Link } from "react-router-dom";
import {
  Flame,
  ShieldCheck,
  AlertCircle,
  ArrowLeft,
  Lock,
  Mail,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useAuth } from "../hooks/useAuth.js";
import { authApi } from "../api/auth.api.js";
import { SkeletonAuth } from "../components/ui/Skeleton.jsx";

export default function LoginPage() {
  const { isAuthenticated, loading } = useAuth();
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [dismissError, setDismissError] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const from = location.state?.from?.pathname || "/inbox";
  const searchParams = new URLSearchParams(location.search);
  const errorParam = searchParams.get("error");

  useEffect(() => {
    if (isAuthenticated) {
      navigate(from, { replace: true });
    }
  }, [isAuthenticated, navigate, from]);

  const handleGoogleLogin = () => {
    setIsRedirecting(true);
    window.location.href = authApi.getGoogleAuthUrl();
  };

  if (loading) {
    return (
      <SkeletonAuth
        message="Connecting securely to your account..."
        subMessage="Verifying session enclave"
      />
    );
  }

  if (isRedirecting) {
    return (
      <SkeletonAuth
        message="Redirecting to Google OAuth..."
        subMessage="Establishing encrypted session handshake"
      />
    );
  }

  return (
    <div className="min-h-screen w-full bg-[var(--bg-primary)] text-[var(--text-primary)] flex flex-col lg:grid lg:grid-cols-2 relative selection:bg-[var(--accent-primary-subtle)]">
      {/* =========================================================================
          LEFT SECTION: PRODUCT PROOF & ENCLAVE ARCHITECTURE STAGE
          ========================================================================= */}
      <section className="relative hidden lg:flex flex-col justify-between p-10 xl:p-14 bg-[var(--bg-secondary)] border-r border-[var(--border-subtle)] overflow-hidden">
        {/* Top: Brand Header & Status */}
        <div className="flex items-center justify-between">
          <Link
            to="/"
            className="group flex items-center gap-3 transition-opacity hover:opacity-90"
            aria-label="InForge Home"
          >
            <div className="btn-notch w-10 h-10 bg-[var(--accent-primary)] flex items-center justify-center text-white shadow-xs transition-transform group-hover:scale-105">
              <Flame className="w-5 h-5 text-white" />
            </div>
            <div className="flex flex-col">
              <span className="font-display font-semibold text-lg tracking-tight text-[var(--text-primary)]">
                InForge
              </span>
              <span className="font-mono text-[10px] uppercase tracking-widest text-[var(--text-muted)]">
                Deterministic Mailbox Safety
              </span>
            </div>
          </Link>

          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-primary)] text-[11px] font-mono text-[var(--text-secondary)]">
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--steel)]" />
            <span>Read-only token scope</span>
          </div>
        </div>

        {/* Center: Mission & Live Architecture Showcase */}
        <div className="my-auto py-6 space-y-6 max-w-xl">
          {/* Mission Headline */}
          <div className="space-y-2">
            <h2 className="font-display text-3xl xl:text-4xl font-semibold tracking-tight text-[var(--text-primary)] leading-[1.2]">
              The AI proposes.
              <br />
              <span className="text-[var(--accent-primary)]">The deterministic engine</span> disposes.
            </h2>
            <p className="font-body text-sm text-[var(--text-secondary)] leading-relaxed">
              InForge isolates your Gmail stream with read-only tokens. Neural models categorize
              and suggest triage actions, but hardcoded safety policies hold absolute veto power.
            </p>
          </div>

          {/* Live Pipeline Simulation Card */}
          <div className="panel-raised rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-5 space-y-4 shadow-sm">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border-subtle)] text-xs font-mono">
              <span className="flex items-center gap-2 text-[var(--text-primary)] font-medium">
                <span className="w-2 h-2 rounded-full bg-[var(--steel)]" />
                STREAM TRIAGE PREVIEW
              </span>
              <span className="px-2 py-0.5 rounded bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[10.5px] text-[var(--text-muted)]">
                gmail.readonly
              </span>
            </div>

            {/* Email Ingestion Mock */}
            <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-2 text-xs">
              <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                <span className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                  <Mail className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                  Stripe &lt;notifications@stripe.com&gt;
                </span>
                <span className="font-mono">10:42 AM</span>
              </div>
              <div className="font-medium text-[var(--text-primary)]">
                Monthly Payout & Statement Available (#INV-8492)
              </div>
              <div className="flex items-center gap-2 pt-1 font-mono text-[10.5px]">
                <span className="px-1.5 py-0.5 rounded bg-[var(--steel-subtle)] text-[var(--steel)] font-semibold">
                  RECEIPT (98.2%)
                </span>
                <span className="text-[var(--text-muted)]">DKIM: PASS</span>
                <span className="text-[var(--text-muted)]">•</span>
                <span className="text-[var(--text-muted)]">RAM Purge: 12ms</span>
              </div>
            </div>

            {/* Three Pipeline Milestones */}
            <div className="grid grid-cols-3 gap-2.5 pt-1 text-center font-mono">
              <div className="p-2.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-1">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">Step 1</div>
                <div className="text-xs font-bold text-[var(--text-primary)]">Inspect</div>
                <div className="text-[10.5px] text-[var(--text-secondary)]">Headers only</div>
              </div>
              <div className="p-2.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-1">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">Step 2</div>
                <div className="text-xs font-bold text-[var(--accent-primary)]">Evaluate</div>
                <div className="text-[10.5px] text-[var(--text-secondary)]">Rule Matrix</div>
              </div>
              <div className="p-2.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-1">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">Step 3</div>
                <div className="text-xs font-bold text-[var(--steel)]">Dispose</div>
                <div className="text-[10.5px] text-[var(--text-secondary)]">0 Bytes saved</div>
              </div>
            </div>
          </div>

          {/* Three Trust Guarantees */}
          <div className="grid grid-cols-3 gap-3 pt-1">
            <div className="p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] space-y-1.5">
              <div className="w-7 h-7 rounded-lg bg-[var(--accent-primary-subtle)] flex items-center justify-center text-[var(--accent-primary)]">
                <Lock className="w-3.5 h-3.5" />
              </div>
              <div className="text-xs font-semibold text-[var(--text-primary)]">Read-Only Scope</div>
              <div className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                Zero permissions to send, modify, or delete your emails.
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] space-y-1.5">
              <div className="w-7 h-7 rounded-lg bg-[var(--steel-subtle)] flex items-center justify-center text-[var(--steel)]">
                <ShieldCheck className="w-3.5 h-3.5" />
              </div>
              <div className="text-xs font-semibold text-[var(--text-primary)]">Zero Storage</div>
              <div className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                Email bodies are processed transiently in RAM and discarded.
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] space-y-1.5">
              <div className="w-7 h-7 rounded-lg bg-[var(--steel-subtle)] flex items-center justify-center text-[var(--steel)]">
                <SlidersHorizontal className="w-3.5 h-3.5" />
              </div>
              <div className="text-xs font-semibold text-[var(--text-primary)]">Deterministic Gate</div>
              <div className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                Your custom rules veto any AI proposal automatically.
              </div>
            </div>
          </div>
        </div>

        {/* Bottom: Verified Architecture Footnote */}
        <div className="border-t border-[var(--border-subtle)] pt-4 flex items-center justify-between text-xs text-[var(--text-muted)] font-mono">
          <span>CREDENTIALS ENCRYPTED</span>
          <span>GOOGLE API POLICY COMPLIANT</span>
        </div>
      </section>

      {/* =========================================================================
          RIGHT SECTION: BALANCED & REASSURING AUTHENTICATION GATEWAY
          ========================================================================= */}
      <section className="min-h-screen w-full flex flex-col justify-between p-6 sm:p-10 xl:p-14 relative bg-[var(--bg-primary)]">
        {/* Top Navigation Bar */}
        <div className="flex items-center justify-between w-full">
          <Link
            to="/"
            className="group inline-flex items-center gap-2 text-xs font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors py-1.5 px-3 rounded-lg hover:bg-[var(--bg-secondary)] border border-transparent hover:border-[var(--border-subtle)]"
          >
            <ArrowLeft className="w-3.5 h-3.5 transition-transform group-hover:-translate-x-0.5" />
            <span>Return to InForge</span>
          </Link>

          {/* Mobile-only InForge Logo */}
          <div className="lg:hidden flex items-center gap-2">
            <div className="btn-notch w-7 h-7 bg-[var(--accent-primary)] flex items-center justify-center text-white">
              <Flame className="w-4 h-4" />
            </div>
            <span className="font-display font-semibold text-sm">InForge</span>
          </div>
        </div>

        {/* Center: Main Authentication Container */}
        <div className="w-full max-w-sm sm:max-w-md mx-auto my-auto py-8">
          <div className="panel-raised p-8 sm:p-10 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] shadow-sm space-y-6">
            {/* Brand Header */}
            <div className="space-y-2 text-center">
              <div className="inline-flex btn-notch w-11 h-11 bg-[var(--accent-primary)] items-center justify-center text-white shadow-xs mx-auto">
                <Flame className="w-5 h-5 text-white" />
              </div>

              <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[var(--text-primary)]">
                Sign In to InForge
              </h1>
              <p className="font-body text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                Connect your Google Workspace or Gmail account to activate autonomous triage under deterministic protection.
              </p>
            </div>

            {/* Error Notification Banner (if any) */}
            {errorParam && !dismissError && (
              <div
                role="alert"
                className="w-full p-3.5 rounded-xl bg-[var(--rust-subtle)] border border-[var(--rust)]/30 text-[var(--rust)] text-left flex items-start justify-between gap-2.5 text-xs"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-[var(--rust)] shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-semibold text-[var(--text-primary)]">
                      {errorParam === "access_denied"
                        ? "Connection canceled — no changes made"
                        : "Authentication Issue"}
                    </p>
                    <p className="text-[11px] text-[var(--rust)]/90">
                      {errorParam === "access_denied"
                        ? "You can connect your account whenever you are ready to arm the safety engine."
                        : `Unable to complete login handshake (${errorParam}).`}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDismissError(true)}
                  className="text-[var(--rust)] hover:opacity-75 cursor-pointer p-0.5 shrink-0"
                  aria-label="Dismiss error"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Google OAuth Action Button */}
            <div className="space-y-3 pt-1">
              <button
                type="button"
                onClick={handleGoogleLogin}
                className="w-full h-12 rounded-xl flex items-center justify-center gap-3 px-5 font-medium text-sm border border-[var(--border-strong)] bg-[var(--bg-primary)] hover:bg-[var(--bg-secondary)] text-[var(--text-primary)] transition-all duration-150 shadow-xs hover:shadow-sm active:scale-[0.98] cursor-pointer"
              >
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                  />
                </svg>
                <span className="font-display font-medium">Continue with Google</span>
              </button>

              <div className="flex items-center justify-center gap-1.5 text-[11px] font-mono text-[var(--text-muted)] pt-1">
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--steel)]" />
                <span>Zero-Persistence Architecture • In-Memory Processing</span>
              </div>
            </div>

            {/* What to Expect Onboarding Primer */}
            <div className="border-t border-[var(--border-subtle)] pt-5 space-y-3">
              <span className="font-mono text-[10.5px] uppercase tracking-wider text-[var(--text-muted)] block">
                What happens after you connect:
              </span>

              <div className="space-y-2.5 text-xs text-[var(--text-secondary)] font-body">
                <div className="flex items-start gap-2.5">
                  <div className="w-5 h-5 rounded bg-[var(--bg-secondary)] border border-[var(--border-subtle)] flex items-center justify-center text-[10px] font-mono font-bold text-[var(--accent-primary)] shrink-0 mt-0.5">
                    1
                  </div>
                  <div>
                    <strong className="text-[var(--text-primary)]">Read-only Stream Ingest:</strong> InForge fetches recent thread headers without ever persisting email bodies.
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <div className="w-5 h-5 rounded bg-[var(--bg-secondary)] border border-[var(--border-subtle)] flex items-center justify-center text-[10px] font-mono font-bold text-[var(--accent-primary)] shrink-0 mt-0.5">
                    2
                  </div>
                  <div>
                    <strong className="text-[var(--text-primary)]">Risk-Free Categorization:</strong> View proposed clusters (Newsletters, Receipts, Personal) in your triage dashboard.
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <div className="w-5 h-5 rounded bg-[var(--bg-secondary)] border border-[var(--border-subtle)] flex items-center justify-center text-[10px] font-mono font-bold text-[var(--accent-primary)] shrink-0 mt-0.5">
                    3
                  </div>
                  <div>
                    <strong className="text-[var(--text-primary)]">Deterministic Rules:</strong> Nothing mutates your Gmail mailbox until you explicitly approve policies.
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom: Subdued Footer */}
        <div className="w-full flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[var(--text-muted)] border-t border-[var(--border-subtle)] pt-4">
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--steel)]" />
            <span className="font-mono text-[11px]">Google OAuth 2.0 Compliant • Zero-Persistence</span>
          </div>

          <div className="flex items-center gap-4 text-[11.5px]">
            <Link to="/how-it-works" className="hover:text-[var(--text-primary)] transition-colors">
              How It Works
            </Link>
            <span>•</span>
            <Link to="/terms" className="hover:text-[var(--text-primary)] transition-colors">
              Terms
            </Link>
            <span>•</span>
            <Link to="/privacy" className="hover:text-[var(--text-primary)] transition-colors">
              Privacy
            </Link>
            <span>•</span>
            <span className="text-[var(--text-muted)]">© 2026 InForge Inc.</span>
          </div>
        </div>
      </section>
    </div>
  );
}

import { Link } from "react-router-dom";
import {
  ShieldCheck,
  Zap,
  RotateCcw,
  ArrowRight,
  CheckCircle2,
  Lock,
  Layers,
} from "lucide-react";
import ComparisonTable from "../components/marketing/ComparisonTable.jsx";
import Badge from "../components/ui/Badge.jsx";
import { useAuth } from "../hooks/useAuth.js";

/**
 * Public Marketing Landing Page.
 * Showcases InForge's value pillars, live interactive badge showcases,
 * and the comparison matrix. Zero fake testimonials.
 */
export function LandingPage() {
  const { isAuthenticated } = useAuth();

  return (
    <div className="space-y-32 py-12 md:py-24 overflow-x-hidden">
      {/* -------------------------------------------------------------
       * SPLIT HERO SECTION
       * ------------------------------------------------------------- */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-[1.3fr_1px_1fr] gap-12 lg:gap-10 items-start">
          {/* Left Column: Text & Actions */}
          <div className="space-y-8 text-left reveal-enter">
            {/* Core Invariant — small nameplate mark, not a kicker pill */}
            <div className="flex items-center gap-3">
              <span className="font-display italic text-5xl leading-none text-[var(--accent-primary)]/25 select-none" aria-hidden="true">§1</span>
              <span className="font-mono text-[11px] tracking-[0.15em] uppercase text-[var(--text-muted)]">
                Deterministic Safety Precedence
              </span>
            </div>

            {/* Display Headline in Fraunces */}
            <h1 className="font-display text-4xl sm:text-6xl lg:text-7xl font-medium text-[var(--text-primary)] tracking-tight leading-[1.08]">
              The AI proposes. <br className="hidden sm:inline" />
              <em className="font-display italic text-[var(--accent-primary)] font-normal">The Safety Engine</em> disposes.
            </h1>

            {/* Subtitle */}
            <p className="font-body text-base sm:text-lg text-[var(--text-secondary)] max-w-2xl leading-relaxed">
              Production-grade Gmail safety and automated triage. Eliminate non-urgent email noise with zero hallucinations, zero persistent body storage, and zero risk of accidental email loss.
            </p>

            {/* Call-to-Action Buttons */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-4 pt-2">
              {isAuthenticated ? (
                <Link
                  to="/inbox"
                  className="w-full sm:w-auto btn-primary touch-target stamp-press flex items-center justify-center gap-2.5 px-8 py-3.5 rounded-xl font-medium text-sm shadow-md shadow-[var(--accent-primary)]/20"
                >
                  <span>Go to Your Mailbox</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              ) : (
                <Link
                  to="/login"
                  className="w-full sm:w-auto btn-primary touch-target stamp-press flex items-center justify-center gap-2.5 px-8 py-3.5 rounded-xl font-medium text-sm shadow-md shadow-[var(--accent-primary)]/20"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>Connect with Google</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              )}

              <Link
                to="/how-it-works"
                className="btn-notch w-full sm:w-auto bg-[var(--bg-secondary)] hover:bg-[var(--bg-tertiary)] text-[var(--text-primary)] border border-[var(--border-subtle)] touch-target stamp-press flex items-center justify-center gap-2 px-6 py-3.5 font-medium text-sm transition-colors"
              >
                <span>Explore Safety Architecture</span>
              </Link>
            </div>

            {/* Security Invariants — stamped tags, not a plain dot-separated text row */}
            <div className="pt-4 flex flex-wrap items-center gap-2.5">
              <span className="tag-notch inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono border border-[var(--steel)]/30 bg-[var(--steel-subtle)] text-[var(--steel)]">
                <Lock className="w-3 h-3" />
                Zero-Persistence Bodies
              </span>
              <span className="tag-notch inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono border border-[var(--steel)]/30 bg-[var(--steel-subtle)] text-[var(--steel)]">
                <ShieldCheck className="w-3 h-3" />
                gmail.readonly
              </span>
              <span className="tag-notch inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono border border-[var(--steel)]/30 bg-[var(--steel-subtle)] text-[var(--steel)]">
                <CheckCircle2 className="w-3 h-3" />
                AES-256-GCM
              </span>
            </div>
          </div>

          {/* Divider — hidden below lg, stretches to match the taller column */}
          <div className="hidden lg:block self-stretch bg-[var(--border-subtle)]" aria-hidden="true"></div>

          {/* Right Column: Safety Spec Nameplate — replaces the generic product screenshot */}
          <div className="pt-10 lg:pt-1 mt-10 lg:mt-0 border-t lg:border-t-0 border-[var(--border-subtle)] reveal-enter reveal-delay-1">
            <span className="font-mono text-[10.5px] tracking-[0.15em] uppercase text-[var(--text-muted)] block mb-4">
              Nameplate — Safety Spec
            </span>
            <div className="divide-y divide-[var(--border-subtle)]">
              <div className="flex items-center justify-between py-3.5 text-sm">
                <span className="text-[var(--text-muted)]">01 — Vault</span>
                <span className="font-mono text-xs text-[var(--text-primary)]">AES-256-GCM</span>
              </div>
              <div className="flex items-center justify-between py-3.5 text-sm">
                <span className="text-[var(--text-muted)]">02 — Storage</span>
                <span className="font-mono text-xs text-[var(--text-primary)]">Zero Persistence</span>
              </div>
              <div className="flex items-center justify-between py-3.5 text-sm">
                <span className="text-[var(--text-muted)]">03 — Scope</span>
                <span className="font-mono text-xs text-[var(--text-primary)]">gmail.readonly</span>
              </div>
              <div className="flex items-center justify-between py-3.5 text-sm">
                <span className="text-[var(--text-muted)]">04 — Status</span>
                <span className="font-mono text-xs text-[var(--accent-primary)]">Guaranteed</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* -------------------------------------------------------------
       * PRODUCT PREVIEW — moved out of the hero, shown as its own beat
       * ------------------------------------------------------------- */}
      <section className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 reveal-enter reveal-delay-2">
        <div className="relative">
          <div className="absolute -inset-1 rounded-2xl bg-gradient-to-r from-[var(--accent-primary)]/30 to-[var(--steel)]/30 blur-xl opacity-70"></div>
          <div className="relative w-full rounded-2xl overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-secondary)] shadow-2xl shadow-[var(--accent-primary)]/10">
            <img
              src="/inbox-preview.jpg"
              alt="InForge inbox showing classified emails — Protected, Receipt, and Newsletter categories with a detail drawer open"
              className="w-full h-auto block"
              loading="eager"
              width="1280"
              height="720"
            />
          </div>
        </div>
      </section>

      {/* -------------------------------------------------------------
       * LIVE PREVIEW SHOWCASE: DETERMINISTIC CLASSIFICATION (Raised Cards)
       * ------------------------------------------------------------- */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="text-center space-y-3 max-w-xl mx-auto">
          <h2 className="font-display text-2xl sm:text-4xl font-bold text-[var(--text-primary)] tracking-tight">
            How The Forge Categorizes In Real-Time
          </h2>
          <p className="font-body text-xs sm:text-sm text-[var(--text-secondary)]">
            Every email is inspected with deterministic regex & header rules before any AI model is consulted.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Card 1: Protected */}
          <div className="triage-card p-6 space-y-4 reveal-enter">
            <span className="font-mono text-[10px] tracking-wider uppercase text-[var(--steel)]">Rule 1 — Absolute</span>
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs text-[var(--text-secondary)]">Chase Bank</span>
              <Badge category="PROTECTED" protectedCategory="FINANCIAL" isProtected={true} />
            </div>
            <h3 className="font-display font-medium text-sm text-[var(--text-primary)]">
              Wire Transfer Confirmation #89421
            </h3>
            <p className="font-mono text-[11px] text-[var(--steel)] leading-relaxed">
              Rule 1 Active: Guaranteed protection against automated archival or modification.
            </p>
          </div>

          {/* Card 2: Receipt */}
          <div className="triage-card p-6 space-y-4 reveal-enter reveal-delay-1">
            <span className="font-mono text-[10px] tracking-wider uppercase text-[var(--text-muted)]">Rule 2 — Auto-Tag</span>
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs text-[var(--text-muted)]">Stripe Billing</span>
              <Badge category="RECEIPT" />
            </div>
            <h3 className="font-display font-medium text-sm text-[var(--text-primary)]">
              Your Monthly Invoice for Cloud Services
            </h3>
            <p className="font-body text-[11px] text-[var(--text-secondary)] leading-relaxed">
              Order identifiers & payment receipts tagged automatically for accounting workflows.
            </p>
          </div>

          {/* Card 3: Newsletter */}
          <div className="triage-card p-6 space-y-4 reveal-enter reveal-delay-2">
            <span className="font-mono text-[10px] tracking-wider uppercase text-[var(--text-muted)]">Rule 3 — Triage Candidate</span>
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs text-[var(--text-muted)]">Substack Dispatch</span>
              <Badge category="NEWSLETTER" />
            </div>
            <h3 className="font-display font-medium text-sm text-[var(--text-primary)]">
              The Engineering Weekly #142
            </h3>
            <p className="font-body text-[11px] text-[var(--text-secondary)] leading-relaxed">
              Verified via List-Unsubscribe RFC header. Safe candidate for 1-click bulk triage.
            </p>
          </div>
        </div>
      </section>

      {/* -------------------------------------------------------------
       * THREE VALUE PILLARS — varied section widths (max-w-4xl)
       * ------------------------------------------------------------- */}
      <section className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="space-y-2 text-center sm:text-left">
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[var(--text-primary)] tracking-tight">
            Built for Zero Failure Tolerances
          </h2>
          <p className="font-body text-xs sm:text-sm text-[var(--text-secondary)]">
            Engineered for users who refuse to trust opaque AI with write access to their primary communication channel.
          </p>
        </div>

        <div className="divide-y divide-[var(--border-subtle)] panel p-6 sm:p-8 rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 shadow-xl shadow-[var(--steel)]/5">
          {/* Pillar 1 */}
          <div className="flex items-start gap-6 py-6 first:pt-0 last:pb-0">
            <span className="font-mono text-4xl font-bold text-[var(--border-strong)] leading-none shrink-0 select-none">01</span>
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-[var(--steel-subtle)] text-[var(--steel)] flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <h3 className="font-display font-bold text-base text-[var(--text-primary)]">
                  Deterministic Precedence
                </h3>
              </div>
              <p className="font-body text-xs text-[var(--text-secondary)] leading-relaxed">
                Banking notices, 2FA codes, legal summons, and payroll emails are sealed under Rule 1. Even if an email has an unsubscribe link, protected status always takes precedence.
              </p>
            </div>
          </div>

          {/* Pillar 2 */}
          <div className="flex items-start gap-6 py-6 first:pt-0 last:pb-0">
            <span className="font-mono text-4xl font-bold text-[var(--border-strong)] leading-none shrink-0 select-none">02</span>
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-[var(--accent-primary-subtle)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
                  <Zap className="w-4 h-4" />
                </div>
                <h3 className="font-display font-bold text-base text-[var(--text-primary)]">
                  Zero-Persistence Bodies
                </h3>
              </div>
              <p className="font-body text-xs text-[var(--text-secondary)] leading-relaxed">
                Raw email contents are never stored in PostgreSQL or browser localStorage. Bodies are proxied live into transient memory when you open the drawer, and purged immediately on close.
              </p>
            </div>
          </div>

          {/* Pillar 3 */}
          <div className="flex items-start gap-6 py-6 first:pt-0 last:pb-0">
            <span className="font-mono text-4xl font-bold text-[var(--border-strong)] leading-none shrink-0 select-none">03</span>
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-[var(--brass-subtle)] text-[var(--brass)] flex items-center justify-center shrink-0">
                  <RotateCcw className="w-4 h-4" />
                </div>
                <h3 className="font-display font-bold text-base text-[var(--text-primary)]">
                  1-Click Rollback State
                </h3>
              </div>
              <p className="font-body text-xs text-[var(--text-secondary)] leading-relaxed">
                Every action records an immutable snapshot before execution. If you change your mind, a single click restores original labels and states with mathematical certainty.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* -------------------------------------------------------------
       * COMPARISON MATRIX
       * ------------------------------------------------------------- */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
        <ComparisonTable />
      </section>

      {/* -------------------------------------------------------------
       * FULL-BLEED BOTTOM CALL TO ACTION
       * ------------------------------------------------------------- */}
      <section className="w-full bg-gradient-to-b from-[var(--bg-secondary)]/40 via-[var(--bg-secondary)] to-[var(--bg-primary)] py-16 sm:py-24 border-y border-[var(--border-subtle)]">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-6">
          <div className="w-12 h-12 rounded-2xl bg-[var(--accent-primary)] flex items-center justify-center text-white mx-auto shadow-lg shadow-[var(--accent-primary)]/30">
            <Layers className="w-6 h-6" />
          </div>

          <div className="space-y-2 max-w-xl mx-auto">
            <h2 className="font-display text-2xl sm:text-4xl font-bold text-[var(--text-primary)] tracking-tight">
              Ready to Forge a Safer Inbox?
            </h2>
            <p className="font-body text-xs sm:text-sm text-[var(--text-secondary)]">
              Connect your primary Gmail account with least-privilege read-only permissions and experience deterministic mailbox clarity.
            </p>
          </div>

          <div className="pt-2">
            {isAuthenticated ? (
              <Link
                to="/inbox"
                className="btn-primary touch-target stamp-press inline-flex items-center gap-2.5 px-8 py-3.5 rounded-xl font-medium text-sm shadow-md shadow-[var(--accent-primary)]/20"
              >
                <span>Return to Mailbox</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            ) : (
              <Link
                to="/login"
                className="btn-primary touch-target stamp-press inline-flex items-center gap-2.5 px-8 py-3.5 rounded-xl font-medium text-sm shadow-md shadow-[var(--accent-primary)]/20"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>Connect with Google</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

export default LandingPage;

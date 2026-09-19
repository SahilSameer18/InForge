import { Link } from "react-router-dom";
import {
  ShieldCheck,
  Zap,
  RotateCcw,
  ArrowRight,
  Flame,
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
    <div className="space-y-24 py-12 md:py-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
      {/* -------------------------------------------------------------
       * HERO SECTION
       * ------------------------------------------------------------- */}
      <section className="text-center space-y-8 max-w-4xl mx-auto pt-6">
        {/* Core Invariant Badge */}
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-mono bg-[var(--ember-subtle)] text-[var(--ember)] border border-[var(--border-subtle)] shadow-xs">
          <Flame className="w-3.5 h-3.5 animate-pulse" />
          <span>The Core Invariant: Deterministic Safety Precedence</span>
        </div>

        {/* Display Headline in Fraunces */}
        <h1 className="font-display text-4xl sm:text-6xl lg:text-7xl font-bold text-[var(--text-primary)] tracking-tight leading-[1.08]">
          The AI Proposes. <br className="hidden sm:inline" />
          <span className="text-[var(--ember)]">The Safety Engine Disposes.</span>
        </h1>

        {/* Subtitle */}
        <p className="font-body text-base sm:text-lg text-[var(--text-secondary)] max-w-2xl mx-auto leading-relaxed">
          Production-grade Gmail safety and automated triage. Eliminate non-urgent email noise with zero hallucinations, zero persistent body storage, and zero risk of accidental email loss.
        </p>

        {/* Call-to-Action Buttons */}
        <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-2">
          {isAuthenticated ? (
            <Link
              to="/inbox"
              className="w-full sm:w-auto btn-primary touch-target stamp-press flex items-center justify-center gap-2.5 px-8 py-3.5 rounded-xl font-medium text-sm shadow-md"
            >
              <span>Go to Your Mailbox</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          ) : (
            <Link
              to="/login"
              className="w-full sm:w-auto btn-primary touch-target stamp-press flex items-center justify-center gap-2.5 px-8 py-3.5 rounded-xl font-medium text-sm shadow-md"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Connect with Google</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          )}

          <Link
            to="/how-it-works"
            className="w-full sm:w-auto bg-[var(--bg-secondary)] hover:bg-[var(--bg-tertiary)] text-[var(--text-primary)] border border-[var(--border-subtle)] touch-target stamp-press flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl font-medium text-sm transition-colors"
          >
            <span>Explore Safety Architecture</span>
          </Link>
        </div>

        {/* Security Invariants Bar */}
        <div className="pt-6 flex flex-wrap items-center justify-center gap-6 text-xs font-mono text-[var(--text-muted)]">
          <div className="flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-[var(--steel)]" />
            <span>Zero-Persistence Bodies</span>
          </div>
          <span>•</span>
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[var(--steel)]" />
            <span>Least-Privilege (gmail.readonly)</span>
          </div>
          <span>•</span>
          <div className="flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--steel)]" />
            <span>AES-256-GCM Vault</span>
          </div>
        </div>

        {/* Product Preview Visual */}
        <div className="w-full mt-10 rounded-2xl overflow-hidden border border-[var(--border-subtle)] shadow-2xl">
          <img
            src="/inbox-preview.jpg"
            alt="InForge inbox showing classified emails — Protected, Receipt, and Newsletter categories with a detail drawer open"
            className="w-full h-auto block"
            loading="eager"
            width="1280"
            height="720"
          />
        </div>
      </section>

      {/* -------------------------------------------------------------
       * LIVE PREVIEW SHOWCASE: DETERMINISTIC CLASSIFICATION
       * ------------------------------------------------------------- */}
      <section className="space-y-6">
        <div className="text-center space-y-2 max-w-xl mx-auto">
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[var(--text-primary)] tracking-tight">
            How The Forge Categorizes In Real-Time
          </h2>
          <p className="font-body text-xs sm:text-sm text-[var(--text-secondary)]">
            Every email is inspected with deterministic regex & header rules before any AI model is consulted.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Card 1: Protected */}
          <div className="panel p-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs text-[var(--text-muted)]">Chase Bank</span>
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
          <div className="panel p-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] space-y-3">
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
          <div className="panel p-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] space-y-3">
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
       * THREE VALUE PILLARS — vertical numbered list layout
       * (Different from the 3-col card grid used in Live Preview above)
       * ------------------------------------------------------------- */}
      <section className="space-y-6 max-w-3xl mx-auto">
        <div className="space-y-1">
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[var(--text-primary)] tracking-tight">
            Built for Zero Failure Tolerances
          </h2>
          <p className="font-body text-xs sm:text-sm text-[var(--text-secondary)]">
            Engineered for users who refuse to trust opaque AI with write access to their primary communication channel.
          </p>
        </div>

        <div className="divide-y divide-[var(--border-subtle)]">
          {/* Pillar 1 */}
          <div className="flex items-start gap-6 py-6">
            <span className="font-mono text-4xl font-bold text-[var(--border-strong)] leading-none shrink-0 select-none">01</span>
            <div className="space-y-1 pt-1">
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
          <div className="flex items-start gap-6 py-6">
            <span className="font-mono text-4xl font-bold text-[var(--border-strong)] leading-none shrink-0 select-none">02</span>
            <div className="space-y-1 pt-1">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-[var(--ember-subtle)] text-[var(--ember)] flex items-center justify-center shrink-0">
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
          <div className="flex items-start gap-6 py-6">
            <span className="font-mono text-4xl font-bold text-[var(--border-strong)] leading-none shrink-0 select-none">03</span>
            <div className="space-y-1 pt-1">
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
      <section className="pt-6">
        <ComparisonTable />
      </section>

      {/* -------------------------------------------------------------
       * BOTTOM CALL TO ACTION
       * ------------------------------------------------------------- */}
      <section className="panel p-8 sm:p-12 rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/60 text-center space-y-6 max-w-4xl mx-auto shadow-md">
        <div className="w-12 h-12 rounded-2xl bg-[var(--ember)] flex items-center justify-center text-white mx-auto shadow-md">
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
              className="btn-primary touch-target stamp-press inline-flex items-center gap-2.5 px-8 py-3.5 rounded-xl font-medium text-sm shadow-md"
            >
              <span>Return to Mailbox</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          ) : (
            <Link
              to="/login"
              className="btn-primary touch-target stamp-press inline-flex items-center gap-2.5 px-8 py-3.5 rounded-xl font-medium text-sm shadow-md"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Connect with Google</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          )}
        </div>
      </section>
    </div>
  );
}

export default LandingPage;

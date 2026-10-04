import { Link } from "react-router-dom";
import { ArrowLeft, FileText, CheckCircle2 } from "lucide-react";

/**
 * Terms of Service Page.
 * Outlines user agreements, OAuth scope boundaries, and zero-persistence terms.
 */
export default function TermsPage() {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12 md:py-20 space-y-12">
      {/* Header */}
      <div className="space-y-4 border-b border-[var(--border-subtle)] pb-8">
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-xs font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors min-h-[44px] px-2.5 rounded hover:bg-[var(--bg-secondary)]"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to InForge</span>
        </Link>
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[var(--steel-subtle)] text-[var(--steel)] text-xs font-mono">
            <FileText className="w-3.5 h-3.5" />
            <span>LEGAL AGREEMENT</span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[var(--text-primary)] tracking-tight">
            Terms of Service
          </h1>
          <p className="font-mono text-xs text-[var(--text-muted)]">
            Last Updated: September 2026 • Platform Preview Draft
          </p>
        </div>
      </div>

      {/* Legal Notice Callout */}
      <div className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/60 text-xs text-[var(--text-secondary)] leading-relaxed space-y-1">
        <p className="font-semibold text-[var(--text-primary)]">Preview Notice</p>
        <p>
          These Terms of Service govern your use of the InForge platform preview. By connecting a Google Workspace or Gmail account, you acknowledge the safety constraints, Gmail permission boundaries, and token handling practices outlined below.
        </p>
      </div>

      {/* Terms Content Sections */}
      <div className="space-y-10 text-sm text-[var(--text-secondary)] leading-relaxed font-body">
        {/* Section 1 */}
        <section className="space-y-3">
          <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">
            1. Scope of Service & Invariants
          </h2>
          <p>
            InForge is a deterministic email categorization, safety, and triage platform. The service operates on an explicit architectural separation: artificial intelligence models suggest classifications, but deterministic rule engines hold absolute authority over all triage outcomes.
          </p>
          <ul className="list-disc pl-5 space-y-1 text-xs font-mono text-[var(--text-secondary)]">
            <li>AI proposals never execute destructive actions without deterministic clearance.</li>
            <li>Users retain complete authority over custom rule definitions and classification thresholds.</li>
          </ul>
        </section>

        {/* Section 2 */}
        <section className="space-y-3">
          <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">
            2. Google OAuth 2.0 and permissions
          </h2>
          <p>
            InForge connects to your Gmail account exclusively through Google OAuth 2.0 and requests only these scopes:
          </p>
          <div className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] space-y-2">
            <div className="flex items-center gap-2 text-xs font-mono text-[var(--text-primary)] font-semibold">
              <CheckCircle2 className="w-4 h-4 text-[var(--steel)]" />
              <span>Requested scopes: gmail.readonly and gmail.modify</span>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              InForge can read headers, apply labels, archive and mark as read after you approve, and save reply drafts. It does not request permission to delete mail, and the only email it sends is an unsubscribe request that you confirm.
            </p>
          </div>
        </section>

        {/* Section 3 */}
        <section className="space-y-3">
          <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">
            3. Zero-Persistence Email Body Policy
          </h2>
          <p>
            InForge enforces a strict zero-persistence architecture for message content. Message bodies are streamed into volatile server memory (RAM) solely for the duration of real-time inspection and drawer display. Raw email bodies are never committed to disk, PostgreSQL databases, or browser local storage.
          </p>
        </section>

        {/* Section 4 */}
        <section className="space-y-3">
          <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">
            4. Token Encryption & Security
          </h2>
          <p>
            Authentication tokens received from Google OAuth are encrypted at rest using industry-standard AES-256-GCM with unique cryptographic initialization vectors before being stored. Access keys are managed via isolated server keystores and are never exposed to public client bundles.
          </p>
        </section>

        {/* Section 5 */}
        <section className="space-y-3">
          <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">
            5. Revocation & Account Deletion
          </h2>
          <p>
            You retain the right to terminate your session and disconnect your Gmail account at any time. When an account is disconnected via InForge:
          </p>
          <ul className="list-disc pl-5 space-y-1 text-xs font-mono text-[var(--text-secondary)]">
            <li>Stored OAuth tokens are permanently and irreversibly purged from our database.</li>
            <li>All associated thread metadata and category caches are cascaded for deletion.</li>
            <li>You may also revoke InForge access directly from your Google Security account settings at any moment.</li>
          </ul>
        </section>

        {/* Section 6 */}
        <section className="space-y-3">
          <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">
            6. Limitation of Liability
          </h2>
          <p>
            InForge is provided on an "as is" and "as available" basis. While our deterministic rule engines are engineered with fail-closed safety invariants, users remain responsible for validating custom policy rules and automated workflow triggers.
          </p>
        </section>
      </div>

      {/* Footer Nav */}
      <div className="pt-8 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs text-[var(--text-muted)] font-mono">
        <Link to="/privacy" className="tap-link hover:text-[var(--text-primary)] transition-colors">
          View Privacy Policy →
        </Link>
        <span>© 2026 InForge Inc.</span>
      </div>
    </div>
  );
}

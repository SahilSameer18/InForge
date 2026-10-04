import { Link } from "react-router-dom";
import { ShieldCheck, ArrowLeft, EyeOff } from "lucide-react";

/**
 * Privacy Policy Page.
 * Discloses data handling practices, least-privilege OAuth scopes,
 * and zero-persistence body processing invariants.
 */
export default function PrivacyPage() {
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
            <EyeOff className="w-3.5 h-3.5" />
            <span>DATA PRIVACY INVARIANTS</span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[var(--text-primary)] tracking-tight">
            Privacy Policy
          </h1>
          <p className="font-mono text-xs text-[var(--text-muted)]">
            Last Updated: September 2026 • Compliant with Google API Services User Data Policy
          </p>
        </div>
      </div>

      {/* Primary Invariant Box */}
      <div className="p-5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/60 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
          <ShieldCheck className="w-4 h-4 text-[var(--steel)]" />
          <span>The Zero-Persistence Body Guarantee</span>
        </div>
        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
          InForge does not persist, save, or train machine learning models on the raw body text of your emails. Email contents are loaded into ephemeral volatile memory (RAM) only during live active inspection and are immediately discarded.
        </p>
      </div>

      {/* Sections */}
      <div className="space-y-10 text-sm text-[var(--text-secondary)] leading-relaxed font-body">
        {/* 1. What We Collect */}
        <section className="space-y-3">
          <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">
            1. Information We Collect
          </h2>
          <p>
            To provide automated email classification and safety triage, InForge accesses metadata through the official Google Gmail API:
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] space-y-1">
              <span className="font-mono text-xs font-semibold text-[var(--text-primary)]">Metadata Stored in Database:</span>
              <ul className="list-disc pl-4 text-xs text-[var(--text-secondary)] space-y-1 pt-1">
                <li>Google User ID and primary email address</li>
                <li>Thread and Message IDs</li>
                <li>Sender headers (From, Return-Path, DKIM/SPF)</li>
                <li>Subject line snippets & timestamps</li>
                <li>Assigned category & safety risk posture tags</li>
              </ul>
            </div>

            <div className="p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] space-y-1">
              <span className="font-mono text-xs font-semibold text-[var(--rust)]">Information NEVER Stored:</span>
              <ul className="list-disc pl-4 text-xs text-[var(--text-secondary)] space-y-1 pt-1">
                <li>Raw email HTML or plaintext bodies</li>
                <li>Email attachment binaries</li>
                <li>Google account login passwords</li>
                <li>Contacts or calendar data</li>
              </ul>
            </div>
          </div>
        </section>

        {/* 2. Google API Policy Compliance */}
        <section className="space-y-3">
          <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">
            2. Google API Services User Data Policy
          </h2>
          <p>
            InForge's use and transfer of information received from Google APIs adheres strictly to the{" "}
            <a
              href="https://developers.google.com/terms/api-services-user-data-policy"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[var(--accent-primary)] underline hover:opacity-80"
            >
              Google API Services User Data Policy
            </a>
            , including the Limited Use requirements:
          </p>
          <ul className="list-disc pl-5 space-y-1.5 text-xs text-[var(--text-secondary)]">
            <li>We do not use Gmail data for serving advertisements.</li>
            <li>We do not transfer Gmail data to third parties unless necessary to provide or improve the core features of InForge, comply with applicable law, or as part of a merger/acquisition with user consent.</li>
            <li>We do not use Gmail data to train generalized AI or machine learning models.</li>
            <li>Humans do not read your email content unless you provide explicit affirmative consent for debugging or security verification.</li>
          </ul>
        </section>

        {/* 3. Data Encryption */}
        <section className="space-y-3">
          <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">
            3. Cryptographic Storage & Encryption
          </h2>
          <p>
            All OAuth tokens (refresh and access tokens) are encrypted before reaching our database using authenticated AES-256-GCM encryption with unique initialization vectors per record. Session cookies are HTTP-only, secure, and configured with SameSite protection against cross-site scripting (XSS) and cross-site request forgery (CSRF).
          </p>
        </section>

        {/* 4. User Rights & Data Erasure */}
        <section className="space-y-3">
          <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">
            4. Your Data Rights & Erasure
          </h2>
          <p>
            Under GDPR, CCPA, and global privacy standards, you maintain absolute sovereignty over your connected mailbox data:
          </p>
          <ul className="list-disc pl-5 space-y-1 text-xs text-[var(--text-secondary)]">
            <li><strong>Access:</strong> You can inspect all categorized thread metadata directly in your dashboard.</li>
            <li><strong>Erasure:</strong> You can disconnect your account at any time. Disconnecting triggers an immediate cascading database purge of all stored tokens, thread metadata, and user records.</li>
            <li><strong>Revocation:</strong> You can independently revoke InForge's OAuth access via the Google Third-Party Apps security dashboard.</li>
          </ul>
        </section>
      </div>

      {/* Footer Nav */}
      <div className="pt-8 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs text-[var(--text-muted)] font-mono">
        <Link to="/terms" className="tap-link hover:text-[var(--text-primary)] transition-colors">
          View Terms of Service →
        </Link>
        <span>© 2026 InForge Inc.</span>
      </div>
    </div>
  );
}

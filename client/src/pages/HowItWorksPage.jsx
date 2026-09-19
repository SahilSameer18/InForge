import { Link } from "react-router-dom";
import {
  ShieldCheck,
  Lock,
  ArrowRight,
  CheckCircle2,
  FileCode2,
  AlertOctagon,
  HelpCircle,
  Check,
} from "lucide-react";

/**
 * How It Works Architectural Deep Dive Page.
 * Explains the 3-state Safety Policy evaluation (ALLOW_AUTO, REQUIRE_APPROVAL, DENY),
 * Tier-1 deterministic classification, and zero-persistence body streaming.
 */
export function HowItWorksPage() {
  const steps = [
    {
      number: "01",
      title: "Delta Ingestion & Cryptographic Token Vault",
      desc: "When connected, InForge establishes an incremental delta sync cursor using Gmail's historyId API. Your OAuth refresh tokens are encrypted using AES-256-GCM with unique 16-byte random IVs and authentication tags. Plaintext credentials are never exposed.",
      icon: Lock,
    },
    {
      number: "02",
      title: "Tier-1 Deterministic Safety Evaluation",
      desc: "Before any AI model is consulted, our deterministic engine scans email headers (Precedence, List-Unsubscribe, Authentication-Results) and regex patterns. Rule 1 guarantees that banking, 2FA, legal, and government emails are unconditionally classified as PROTECTED.",
      icon: ShieldCheck,
    },
    {
      number: "03",
      title: "Zero-Persistence In-Memory Body Streaming",
      desc: "Raw email bodies and HTML are NEVER persisted to PostgreSQL or cached in browser localStorage. When you inspect an email in the detail drawer, the body is fetched live in memory via Google's API, sanitized, and immediately discarded upon drawer close.",
      icon: FileCode2,
    },
  ];

  const safetyStates = [
    {
      state: "ALLOW_AUTO",
      badgeClass: "bg-[var(--steel-subtle)] text-[var(--steel)] border-[var(--border-subtle)]",
      title: "Automated Execution",
      desc: "Permitted strictly for verified newsletters (List-Unsubscribe validated) and low-risk bulk mail. Executes deterministic label moves safely.",
      icon: Check,
    },
    {
      state: "REQUIRE_APPROVAL",
      badgeClass: "bg-[var(--ember-subtle)] text-[var(--ember)] border-[var(--border-subtle)]",
      title: "Human-in-the-Loop Triage",
      desc: "Generated as an ActionProposal in the Triage queue. The user must review the proposed action and explicitly click Approve before anything touches the mailbox.",
      icon: HelpCircle,
    },
    {
      state: "DENY",
      badgeClass: "bg-[var(--rust-subtle)] text-[var(--rust)] border-[var(--rust)]",
      title: "Hard Policy Block",
      desc: "Safety Engine hard stop. Any proposal attempting to archive or delete a PROTECTED email (Rule 1) is immediately rejected and recorded in immutable audit logs.",
      icon: AlertOctagon,
    },
  ];

  return (
    <div className="space-y-20 py-12 md:py-20 max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
      {/* Page Header */}
      <section className="text-center space-y-4 max-w-3xl mx-auto">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono bg-[var(--steel-subtle)] text-[var(--steel)] border border-[var(--border-subtle)]">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Safety Engine Architecture</span>
        </div>
        <h1 className="font-display text-3xl sm:text-5xl font-bold text-[var(--text-primary)] tracking-tight">
          How InForge Enforces Deterministic Safety
        </h1>
        <p className="font-body text-sm sm:text-base text-[var(--text-secondary)] leading-relaxed">
          A transparent look under the hood at how our event-driven delta sync, deterministic classifier, and 3-way policy engine work in harmony.
        </p>
      </section>

      {/* 3-Step Lifecycle Architecture */}
      <section className="space-y-8">
        <h2 className="font-display text-2xl font-bold text-[var(--text-primary)] tracking-tight">
          The 3-Step Ingestion Lifecycle
        </h2>

        <div className="space-y-6">
          {steps.map((step) => {
            const Icon = step.icon;
            return (
              <div
                key={step.number}
                className="panel p-6 sm:p-8 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] flex flex-col sm:flex-row items-start gap-6 shadow-sm"
              >
                <div className="w-12 h-12 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--ember)] shrink-0 font-mono font-bold text-sm">
                  {step.number}
                </div>

                <div className="space-y-2 flex-1">
                  <div className="flex items-center gap-2">
                    <Icon className="w-4 h-4 text-[var(--steel)]" />
                    <h3 className="font-display font-semibold text-lg text-[var(--text-primary)]">
                      {step.title}
                    </h3>
                  </div>
                  <p className="font-body text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                    {step.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3-State Safety Policy Decision Matrix */}
      <section className="space-y-8">
        <div className="space-y-2">
          <h2 className="font-display text-2xl font-bold text-[var(--text-primary)] tracking-tight">
            The 3-State Safety Engine
          </h2>
          <p className="font-body text-xs sm:text-sm text-[var(--text-secondary)]">
            Every proposed action must pass through the deterministic safety filter, resolving to one of three strictly enforced policy states:
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {safetyStates.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.state}
                className="panel p-6 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] space-y-4 flex flex-col justify-between shadow-sm"
              >
                <div className="space-y-3">
                  <div className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono border font-semibold ${item.badgeClass}`}>
                    <Icon className="w-3.5 h-3.5" />
                    <span>{item.state}</span>
                  </div>
                  <h3 className="font-display font-semibold text-base text-[var(--text-primary)]">
                    {item.title}
                  </h3>
                  <p className="font-body text-xs text-[var(--text-secondary)] leading-relaxed">
                    {item.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 1-Click Rollback Architecture */}
      <section className="panel p-8 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 space-y-4">
        <div className="flex items-center gap-2 text-xs font-mono text-[var(--steel)]">
          <CheckCircle2 className="w-4 h-4" />
          <span>Transactional Reversibility Guarantee</span>
        </div>
        <h2 className="font-display text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
          Instant 1-Click Rollback State Machine
        </h2>
        <p className="font-body text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed max-w-3xl">
          Whenever an action is approved and executed, InForge saves an immutable snapshot of the email’s exact label states prior to mutation. If you ever want to revert an action, our rollback engine restores the original labels without data loss.
        </p>
      </section>

      {/* Bottom Action */}
      <section className="text-center pt-4">
        <Link
          to="/login"
          className="btn-primary touch-target stamp-press inline-flex items-center gap-2 px-8 py-3.5 rounded-xl font-medium text-sm shadow-md"
        >
          <ShieldCheck className="w-4 h-4" />
          <span>Connect Your Mailbox</span>
          <ArrowRight className="w-4 h-4" />
        </Link>
      </section>
    </div>
  );
}

export default HowItWorksPage;

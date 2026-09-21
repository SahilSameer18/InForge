import { Check, X, Shield, AlertTriangle } from "lucide-react";

/**
 * High-impact Comparison Table contrasting traditional opaque AI email tools
 * with InForge's deterministic safety-first architecture.
 */
export function ComparisonTable() {
  const comparisonItems = [
    {
      dimension: "Email Body Storage",
      opaqueAi: "Permanently stored in third-party databases and vector stores",
      inforge: "Zero-Persistence: Streamed live in-memory and immediately purged on close",
      isSafetyCritical: true,
    },
    {
      dimension: "Triage & Classification",
      opaqueAi: "Black-box LLM hallucinations classify and auto-archive unpredictably",
      inforge: "Deterministic Tier-1 Rules: Banking, legal & 2FA alerts are unconditionally protected",
      isSafetyCritical: true,
    },
    {
      dimension: "API Permissions",
      opaqueAi: "Demands full mailbox write & permanent delete access upfront",
      inforge: "Least-Privilege: Restricted strictly to gmail.readonly. Permanent delete excluded",
      isSafetyCritical: true,
    },
    {
      dimension: "Credential Storage",
      opaqueAi: "Plaintext or static database column encryption",
      inforge: "AES-256-GCM Cryptographic Vault with 16-byte random IVs & auth tags",
      isSafetyCritical: false,
    },
    {
      dimension: "Auditability & Undo",
      opaqueAi: "Irreversible actions with zero audit trail",
      inforge: "Immutable audit logs capturing previousState before any execution",
      isSafetyCritical: false,
    },
  ];

  return (
    <div className="w-full space-y-4">
      <div className="text-center max-w-2xl mx-auto space-y-2 pb-2">
        <div className="tag-notch inline-flex items-center gap-1.5 px-3 py-1 text-xs font-mono bg-[var(--accent-primary-subtle)] text-[var(--accent-primary)] border border-[var(--border-subtle)]">
          <Shield className="w-3.5 h-3.5" />
          <span>Architectural Integrity</span>
        </div>
        <h3 className="font-display text-2xl sm:text-3xl font-bold text-[var(--text-primary)] tracking-tight">
          Why Autonomous AI Fails at Email
        </h3>
        <p className="font-body text-xs sm:text-sm text-[var(--text-secondary)]">
          LLMs should propose actions, not execute them unchecked. InForge guarantees deterministic guardrails between AI models and your real mailbox.
        </p>
      </div>

      <div className="btn-notch panel border border-[var(--border-subtle)] overflow-hidden shadow-lg" style={{ "--notch": "20px" }}>
        {/* Table Header */}
        <div className="grid grid-cols-1 md:grid-cols-12 border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-xs font-mono uppercase tracking-wider text-[var(--text-muted)]">
          <div className="p-4 md:col-span-4 font-semibold text-[var(--text-primary)]">
            Architectural Dimension
          </div>
          <div className="p-4 md:col-span-4 border-t md:border-t-0 md:border-l border-[var(--border-subtle)] flex items-center gap-2 text-[var(--rust)]">
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Traditional AI Agents</span>
          </div>
          <div className="p-4 md:col-span-4 border-t md:border-t-0 md:border-l border-[var(--border-subtle)] flex items-center gap-2 text-[var(--steel)] bg-[var(--steel-subtle)]/30 font-semibold">
            <Shield className="w-3.5 h-3.5" />
            <span>InForge Safety Platform</span>
          </div>
        </div>

        {/* Table Rows */}
        <div className="divide-y divide-[var(--border-subtle)]">
          {comparisonItems.map((item) => (
            <div
              key={item.dimension}
              className="grid grid-cols-1 md:grid-cols-12 text-xs font-body transition-colors hover:bg-[var(--bg-secondary)]/40"
            >
              {/* Dimension Title */}
              <div className="p-4 md:col-span-4 font-display font-medium text-[var(--text-primary)] flex items-center">
                {item.dimension}
              </div>

              {/* Traditional AI Column */}
              <div className="p-4 md:col-span-4 border-t md:border-t-0 md:border-l border-[var(--border-subtle)] text-[var(--text-secondary)] flex flex-col sm:flex-row items-start gap-2.5">
                <span className="tag-notch inline-flex items-center gap-1 px-1.5 py-0.5 text-[9.5px] font-mono uppercase bg-[var(--rust-subtle)] text-[var(--rust)] border border-[var(--rust)]/30 shrink-0">
                  <X className="w-3 h-3" />
                  <span>Risk</span>
                </span>
                <span className="leading-relaxed">{item.opaqueAi}</span>
              </div>

              {/* InForge Column */}
              <div className="p-4 md:col-span-4 border-t md:border-t-0 md:border-l border-[var(--border-subtle)] text-[var(--text-primary)] bg-[var(--steel-subtle)]/15 font-medium flex flex-col sm:flex-row items-start gap-2.5">
                <span className="tag-notch inline-flex items-center gap-1 px-1.5 py-0.5 text-[9.5px] font-mono uppercase bg-[var(--steel-subtle)] text-[var(--steel)] border border-[var(--steel)]/30 shrink-0">
                  <Check className="w-3 h-3" />
                  <span>Guaranteed</span>
                </span>
                <span className="leading-relaxed">{item.inforge}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default ComparisonTable;

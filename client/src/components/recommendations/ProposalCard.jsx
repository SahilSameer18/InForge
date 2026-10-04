import {
  Archive,
  Tag,
  MailCheck,
  Trash2,
  ShieldCheck,
  Check,
  X,
  Clock,
  Lock,
} from "lucide-react";
import Button from "../ui/Button.jsx";

const ACTION_CONFIG = {
  ARCHIVE: {
    label: "Archive",
    icon: Archive,
    color: "bg-[var(--brass-subtle)] text-[var(--brass)] border-[var(--brass)]/30",
  },
  LABEL: {
    label: "Apply Label",
    icon: Tag,
    color: "bg-[var(--accent-primary-subtle)] text-[var(--accent-primary)] border-[var(--accent-primary)]/30",
  },
  MARK_READ: {
    label: "Mark Read",
    icon: MailCheck,
    color: "bg-[var(--steel-subtle)] text-[var(--steel)] border-[var(--steel)]/30",
  },
  TRASH: {
    label: "Trash",
    icon: Trash2,
    color: "bg-[var(--rust-subtle)] text-[var(--rust)] border-[var(--rust)]/30",
  },
};

const RISK_CONFIG = {
  SAFE: {
    label: "Safe",
    badge: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
    dot: "bg-emerald-400",
  },
  LOW: {
    label: "Low Risk",
    badge: "bg-sky-500/10 text-sky-400 border-sky-500/20",
    dot: "bg-sky-400",
  },
  MEDIUM: {
    label: "Medium Risk",
    badge: "bg-amber-500/10 text-amber-400 border-amber-500/20",
    dot: "bg-amber-400",
  },
  CRITICAL: {
    label: "Critical Risk",
    badge: "bg-[var(--rust-subtle)] text-[var(--rust)] border-[var(--rust)]/30",
    dot: "bg-[var(--rust)]",
  },
};

export default function ProposalCard({
  proposal,
  onApprove,
  onReject,
  isProcessing = false,
}) {
  if (!proposal) return null;

  const email = proposal.email || {};
  const actionType = proposal.proposedAction || "ARCHIVE";
  const actionMeta = ACTION_CONFIG[actionType] || ACTION_CONFIG.ARCHIVE;
  const ActionIcon = actionMeta.icon;

  const riskLevel = proposal.riskLevel || "LOW";
  const riskMeta = RISK_CONFIG[riskLevel] || RISK_CONFIG.LOW;

  const confidencePct = Math.round((proposal.confidence || 0) * 100);
  const isHighConfidence = confidencePct >= 90;
  const isVetoed = proposal.decision === "DENY";
  const modelVersion = email.classification?.modelVersion || "";
  const isRuleBased = modelVersion.startsWith("deterministic");
  const reasonLabel = isRuleBased ? "Why this was suggested (fixed rules)" : "Why this was suggested (Gemini)";

  const dateStr = email.receivedAt
    ? new Date(email.receivedAt).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
      })
    : "Recent";

  return (
    <article
      role="article"
      aria-label={`Action proposal for ${email.subject || "email"}`}
      className={`panel-raised rounded-2xl border transition-all duration-200 p-5 sm:p-6 flex flex-col justify-between space-y-5 relative overflow-hidden group ${
        isVetoed
          ? "border-[var(--rust)]/30 bg-[var(--rust-subtle)]/20"
          : "border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-primary)]"
      }`}
    >
      {/* =========================================================================
          TOP: SENDER PROFILE & ACTION BADGE
          ========================================================================= */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-subtle)] flex items-center justify-center font-mono text-xs font-semibold text-[var(--text-primary)] shrink-0">
            {(email.sender?.[0] || "E").toUpperCase()}
          </div>
          <div className="flex flex-col min-w-0">
            <span className="font-body text-xs font-semibold text-[var(--text-primary)] truncate">
              {email.sender || "Unknown Sender"}
            </span>
            <span className="font-mono text-xs text-[var(--text-muted)] truncate">
              {email.senderDomain ? `@${email.senderDomain}` : ""}
            </span>
          </div>
        </div>

        {/* Proposed Action Badge */}
        <div
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono font-semibold border shrink-0 ${actionMeta.color}`}
          title={`Proposed Action: ${actionMeta.label}`}
        >
          <ActionIcon className="w-3.5 h-3.5" />
          <span>{actionMeta.label}</span>
        </div>
      </div>

      {/* =========================================================================
          MIDDLE: SUBJECT & SNIPPET
          ========================================================================= */}
      <div className="space-y-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="font-display text-sm sm:text-base font-semibold text-[var(--text-primary)] tracking-tight line-clamp-1">
            {email.subject || "No Subject"}
          </h3>
          <span className="font-mono text-xs text-[var(--text-muted)] shrink-0">
            {dateStr}
          </span>
        </div>
        <p className="font-body text-xs text-[var(--text-secondary)] line-clamp-2 leading-relaxed">
          {email.snippet || "No preview snippet available."}
        </p>
      </div>

      {/* =========================================================================
          AI REASONING ENCLAVE
          ========================================================================= */}
      <div className="p-3.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-1.5">
        <div className="text-xs font-semibold text-[var(--text-secondary)]">{reasonLabel}</div>
        <p className="font-body text-xs text-[var(--text-primary)] leading-relaxed">
          {proposal.reason || "No reason was recorded for this suggestion."}
        </p>
      </div>

      {/* =========================================================================
          SIGNALS: CONFIDENCE, RISK & SAFETY DECISION
          ========================================================================= */}
      <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] text-xs">
        {/* Left: Confidence & Risk */}
        <div className="flex items-center gap-2">
          {/* Confidence Chip */}
          <div
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-mono font-semibold border ${
              isHighConfidence
                ? "bg-[var(--steel-subtle)] text-[var(--steel)] border-[var(--steel)]/30"
                : "bg-amber-500/10 text-amber-400 border-amber-500/20"
            }`}
            title={`Confidence: ${confidencePct}%`}
          >
            <span>{confidencePct}%</span>
            <span className="text-xs opacity-80">confidence</span>
          </div>

          {/* Risk Level Badge */}
          <div
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-mono font-semibold border ${riskMeta.badge}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${riskMeta.dot}`} />
            <span>{riskMeta.label}</span>
          </div>
        </div>

        {/* Right: Decision Gating Status */}
        <div className="flex items-center gap-1 font-mono text-xs">
          {isVetoed ? (
            <span className="inline-flex items-center gap-1 text-[var(--rust)] font-semibold">
              <Lock className="w-3 h-3" />
              <span>Blocked by Safety Engine</span>
            </span>
          ) : proposal.decision === "ALLOW_AUTO" ? (
            <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
              <ShieldCheck className="w-3 h-3" />
              <span>Safe to approve</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[var(--text-muted)] font-medium">
              <Clock className="w-3 h-3" />
              <span>Needs your approval</span>
            </span>
          )}
        </div>
      </div>

      {/* =========================================================================
          BOTTOM: ACTIONS (APPROVE / REJECT)
          ========================================================================= */}
      <div className="pt-2 flex items-center justify-end gap-2.5">
        {/* Reject / Dismiss Button */}
        <Button
          variant="secondary"
          size="sm"
          disabled={isProcessing}
          onClick={() => onReject(proposal.id)}
          aria-label={`Reject proposal to ${actionMeta.label} "${email.subject}"`}
          className="text-xs font-mono gap-1.5 touch-target stamp-press"
        >
          <X className="w-3.5 h-3.5" />
          <span>Dismiss</span>
        </Button>

        {/* Approve Button */}
        <Button
          variant={isVetoed ? "secondary" : "primary"}
          size="sm"
          disabled={isVetoed || isProcessing}
          isLoading={isProcessing}
          onClick={() => onApprove(proposal.id)}
          aria-label={`Approve proposal to ${actionMeta.label} "${email.subject}"`}
          className={`text-xs font-mono gap-1.5 touch-target stamp-press ${
            isVetoed ? "cursor-not-allowed opacity-50" : ""
          }`}
          title={
            isVetoed
              ? "Cannot be approved: Vetoed by deterministic Safety Engine (Rule 1/2 Invariant)."
              : `Execute ${actionMeta.label} on Gmail`
          }
        >
          <Check className="w-3.5 h-3.5" />
          <span>{isVetoed ? "Vetoed" : "Approve Action"}</span>
        </Button>
      </div>
    </article>
  );
}

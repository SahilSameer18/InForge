import {
  ShieldAlert,
  ShieldCheck,
  Lock,
  Landmark,
  Scale,
  Briefcase,
  Building2,
  Tag,
  Archive,
  MailCheck,
} from "lucide-react";
import ConfidenceSlider from "./ConfidenceSlider.jsx";

const CATEGORY_META = {
  FINANCIAL: {
    label: "Financial & Banking",
    icon: Landmark,
    description: "Bank statements, wire transfers, invoices, receipts, and payment authorizations.",
    risk: "CRITICAL",
  },
  SECURITY_ALERT: {
    label: "Security & Authentication",
    icon: ShieldAlert,
    description: "2FA codes, password resets, unusual sign-in alerts, and Google security pings.",
    risk: "CRITICAL",
  },
  LEGAL: {
    label: "Legal & Compliance",
    icon: Scale,
    description: "Contracts, NDAs, litigation notices, terms revisions, and compliance records.",
    risk: "HIGH",
  },
  EMPLOYMENT: {
    label: "Employment & Payroll",
    icon: Briefcase,
    description: "Offer letters, payroll notifications, tax documents (W-2/1099), and benefits.",
    risk: "HIGH",
  },
  GOVERNMENT: {
    label: "Government & Tax",
    icon: Building2,
    description: "IRS communications, municipal tax notices, court summons, and passport renewals.",
    risk: "HIGH",
  },
};

const AVAILABLE_ACTIONS = [
  { id: "LABEL", label: "Apply Category Label", icon: Tag },
  { id: "ARCHIVE", label: "Archive from Inbox", icon: Archive },
  { id: "MARK_READ", label: "Mark as Read", icon: MailCheck },
];

/**
 * Component: PolicyToggleCard.jsx
 *
 * Configures the safety policy for a single protected category.
 * Enforces Rule 1 (Category Shield) and Rule 2 (TRASH Prohibition).
 */
export default function PolicyToggleCard({
  policy,
  onUpdate,
  isSaving = false,
}) {
  const meta = CATEGORY_META[policy.category] || {
    label: policy.category,
    icon: ShieldAlert,
    description: "Protected category policy.",
    risk: "HIGH",
  };

  const Icon = meta.icon;
  const isProtected = policy.isProtected ?? true;
  const minConfidence = policy.minConfidence ?? 0.9;
  const allowedActions = Array.isArray(policy.allowedActions) ? policy.allowedActions : [];

  const handleToggleProtected = () => {
    onUpdate({ isProtected: !isProtected });
  };

  const handleConfidenceChange = (newConfidence) => {
    onUpdate({ minConfidence: newConfidence });
  };

  const handleToggleAction = (actionId) => {
    const nextActions = allowedActions.includes(actionId)
      ? allowedActions.filter((a) => a !== actionId)
      : [...allowedActions, actionId];
    onUpdate({ allowedActions: nextActions });
  };

  return (
    <div
      className={`panel-raised rounded-2xl border p-5 sm:p-6 transition-all duration-200 space-y-6 ${
        isProtected
          ? "border-[var(--border-subtle)] bg-[var(--bg-primary)] shadow-sm"
          : "border-[var(--border-subtle)]/60 bg-[var(--bg-secondary)]/50 opacity-80"
      }`}
    >
      {/* Top Bar: Icon + Category Name + Master Protection Switch */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div
            className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 border ${
              isProtected
                ? "bg-[var(--brass-subtle)] text-[var(--brass)] border-[var(--brass)]/30"
                : "bg-[var(--bg-tertiary)] text-[var(--text-muted)] border-[var(--border-subtle)]"
            }`}
          >
            <Icon className="w-5 h-5" />
          </div>

          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-display font-semibold text-base text-[var(--text-primary)]">
                {meta.label}
              </h3>
              <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded border border-red-500/30 bg-red-500/10 text-red-400">
                {meta.risk} RISK
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {meta.description}
            </p>
          </div>
        </div>

        {/* Master Protection Toggle Switch */}
        <button
          type="button"
          role="switch"
          aria-checked={isProtected}
          onClick={handleToggleProtected}
          disabled={isSaving}
          aria-label={`Toggle protection for ${meta.label}`}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/50 disabled:opacity-50 min-h-[44px] items-center ${
            isProtected ? "bg-[var(--accent-primary)]" : "bg-[var(--bg-tertiary)]"
          }`}
        >
          <span
            aria-hidden="true"
            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
              isProtected ? "translate-x-5" : "translate-x-0"
            }`}
          />
        </button>
      </div>

      {/* Rule 1 Invariant Active Banner */}
      {isProtected && (
        <div
          className="p-3 rounded-xl border border-[var(--brass)]/20 bg-[var(--brass-subtle)]/40 flex items-start gap-2.5 text-xs text-[var(--brass)]"
          role="note"
        >
          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-[var(--brass)]" />
          <span className="leading-relaxed">
            <strong>Rule 1 Invariant Active:</strong> The Safety Engine will automatically veto
            (<code className="font-mono font-bold text-[11px]">DENY</code>) any attempt to delete or archive
            emails in this category unless explicitly approved.
          </span>
        </div>
      )}

      {/* Confidence Threshold Slider */}
      <div className="pt-2 border-t border-[var(--border-subtle)]">
        <ConfidenceSlider
          value={minConfidence}
          onChange={handleConfidenceChange}
          disabled={isSaving || !isProtected}
          label="Category Confidence Gate"
        />
      </div>

      {/* Allowed Actions Matrix */}
      <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
        <span className="font-display font-medium text-xs text-[var(--text-secondary)] uppercase tracking-wider block">
          Allowlisted Action Mutations
        </span>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {AVAILABLE_ACTIONS.map((action) => {
            const ActionIcon = action.icon;
            const isChecked = allowedActions.includes(action.id);
            return (
              <label
                key={action.id}
                className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-3 cursor-pointer select-none transition-colors min-h-[44px] ${
                  isChecked && isProtected
                    ? "border-[var(--accent-primary)]/40 bg-[var(--accent-primary-subtle)]/20 text-[var(--text-primary)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]"
                } ${!isProtected || isSaving ? "opacity-60 cursor-not-allowed" : ""}`}
              >
                <div className="flex items-center gap-2">
                  <ActionIcon className="w-3.5 h-3.5" />
                  <span>{action.label}</span>
                </div>
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => handleToggleAction(action.id)}
                  disabled={!isProtected || isSaving}
                  className="w-4 h-4 rounded border-[var(--border-subtle)] text-[var(--accent-primary)] focus:ring-[var(--accent-primary)]"
                />
              </label>
            );
          })}

          {/* Rule 2 Permanent Invariant: TRASH is permanently forbidden */}
          <div
            className="p-3 rounded-xl border border-red-500/20 bg-red-500/5 text-xs flex items-center justify-between gap-3 opacity-75 min-h-[44px]"
            title="Rule 2 Invariant: TRASH can never be allowlisted under any circumstance."
          >
            <div className="flex items-center gap-2 text-red-400">
              <Lock className="w-3.5 h-3.5 text-red-400 shrink-0" />
              <span>Permanent Deletion (TRASH)</span>
            </div>
            <span className="font-mono text-[10px] font-bold text-red-400 px-1.5 py-0.5 rounded bg-red-500/10 border border-red-500/20 shrink-0">
              FORBIDDEN (Rule 2)
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

import { ShieldCheck, Receipt, Newspaper, User, HelpCircle, Lock } from "lucide-react";

const CATEGORY_CONFIG = {
  PROTECTED: {
    label: "Protected",
    icon: ShieldCheck,
    bg: "bg-[var(--steel-subtle)]",
    text: "text-[var(--steel)]",
    border: "border-[var(--steel)]/30",
    dot: "status-dot--safe",
  },
  RECEIPT: {
    label: "Receipt",
    icon: Receipt,
    bg: "bg-[var(--brass-subtle)]",
    text: "text-[var(--brass)]",
    border: "border-[var(--brass)]/30",
    dot: "status-dot--pending",
  },
  NEWSLETTER: {
    label: "Newsletter",
    icon: Newspaper,
    bg: "bg-[var(--accent-primary-subtle)]",
    text: "text-[var(--accent-primary)]",
    border: "border-[var(--accent-primary)]/30",
    dot: "status-dot--pending",
  },
  PERSONAL: {
    label: "Personal",
    icon: User,
    bg: "bg-[var(--bg-secondary)]",
    text: "text-[var(--text-primary)]",
    border: "border-[var(--border-subtle)]",
    dot: "status-dot--safe",
  },
  UNCATEGORIZED: {
    label: "Uncategorized",
    icon: HelpCircle,
    bg: "bg-[var(--bg-secondary)]",
    text: "text-[var(--text-muted)]",
    border: "border-[var(--border-subtle)]",
    dot: "status-dot--pending",
  },
};

export default function Badge({
  category = "UNCATEGORIZED",
  isProtected = false,
  protectedCategory = null,
  size = "md",
  className = "",
}) {
  const normalizedCategory = (category || "UNCATEGORIZED").toUpperCase();
  const config = CATEGORY_CONFIG[normalizedCategory] || CATEGORY_CONFIG.UNCATEGORIZED;
  const Icon = isProtected ? Lock : config.icon;

  let displayLabel = config.label;
  if (isProtected && protectedCategory) {
    displayLabel = `${protectedCategory.replace("_", " ")}`;
  }

  const sizeClasses =
    size === "sm"
      ? "px-2 py-0.5 text-[11px] gap-1"
      : "px-2.5 py-1 text-[10px] gap-1.5";

  return (
    <span
      className={`tag-notch inline-flex items-center font-mono font-medium border transition-colors select-none ${config.bg} ${config.text} ${config.border} ${sizeClasses} ${className}`}
    >
      <Icon className="w-3 h-3 shrink-0" />
      <span className="truncate max-w-[100px] uppercase tracking-wider">{displayLabel}</span>
    </span>
  );
}

import { ShieldCheck, Receipt, Newspaper, User, Layers } from "lucide-react";

const CATEGORIES = [
  { id: "ALL", label: "All Items", icon: Layers },
  { id: "PROTECTED", label: "Protected", icon: ShieldCheck, color: "var(--steel)" },
  { id: "RECEIPT", label: "Receipts", icon: Receipt, color: "var(--brass)" },
  { id: "NEWSLETTER", label: "Newsletters", icon: Newspaper, color: "var(--accent-primary)" },
  { id: "PERSONAL", label: "Personal", icon: User },
];

export default function CategoryFilters({
  activeCategory = "ALL",
  onSelectCategory,
  className = "",
}) {
  const handleKeyDown = (e, index) => {
    let nextIndex = null;
    if (e.key === "ArrowRight") {
      nextIndex = (index + 1) % CATEGORIES.length;
    } else if (e.key === "ArrowLeft") {
      nextIndex = (index - 1 + CATEGORIES.length) % CATEGORIES.length;
    } else if (e.key === "Home") {
      nextIndex = 0;
    } else if (e.key === "End") {
      nextIndex = CATEGORIES.length - 1;
    }

    if (nextIndex !== null) {
      e.preventDefault();
      onSelectCategory(CATEGORIES[nextIndex].id);
      const tabElements = e.currentTarget.parentElement?.querySelectorAll('[role="tab"]');
      tabElements?.[nextIndex]?.focus();
    }
  };

  return (
    <div
      role="tablist"
      aria-label="Filter emails by category"
      className={`flex items-center gap-1.5 overflow-x-auto py-1 scrollbar-none select-none ${className}`}
    >
      {CATEGORIES.map((cat, index) => {
        const isActive = activeCategory === cat.id;
        const Icon = cat.icon;

        return (
          <button
            key={cat.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            tabIndex={isActive ? 0 : -1}
            onKeyDown={(e) => handleKeyDown(e, index)}
            onClick={() => onSelectCategory(cat.id)}
            className={`btn-notch touch-target flex items-center gap-2 px-3.5 py-2 text-xs font-medium transition-all duration-150 cursor-pointer shrink-0 border ${
              isActive
                ? "bg-[var(--accent-primary-subtle)] text-[var(--accent-primary)] border-[var(--accent-primary)] font-semibold shadow-xs"
                : "bg-[var(--bg-primary)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-secondary)]"
            }`}
          >
            <Icon
              className={`w-3.5 h-3.5 shrink-0 ${
                isActive ? "text-[var(--accent-primary)]" : "text-[var(--text-muted)]"
              }`}
            />
            <span className="whitespace-nowrap">{cat.label}</span>
          </button>
        );
      })}
    </div>
  );
}

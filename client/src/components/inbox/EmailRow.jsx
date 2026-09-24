import Badge from "../ui/Badge.jsx";

function formatEmailDate(dateString) {
  if (!dateString) return "";
  try {
    const date = new Date(dateString);
    const now = new Date();
    const diffHours = (now.getTime() - date.getTime()) / (1000 * 60 * 60);

    if (diffHours < 24) {
      return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    }
    if (diffHours < 24 * 7) {
      return date.toLocaleDateString([], { weekday: "short" });
    }
    return date.toLocaleDateString([], { month: "short", day: "numeric" });
  } catch {
    return "";
  }
}

export default function EmailRow({ email, isSelected = false, onSelect }) {
  if (!email) return null;

  const senderName = email.sender || "Unknown Sender";
  const senderEmail = email.senderDomain ? `@${email.senderDomain}` : "";
  const initial = (senderName.charAt(0) || "U").toUpperCase();
  const dateFormatted = formatEmailDate(email.receivedAt);

  const handleClick = () => {
    if (typeof onSelect === "function") {
      onSelect(email);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      handleClick();
    }
  };

  return (
    <div
      role="row"
      tabIndex={0}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      aria-selected={isSelected}
      className={`row-hairline group p-4 border-b border-[var(--border-subtle)] transition-all duration-150 cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] focus-visible:z-10 flex flex-col @[900px]:grid @table:grid @[900px]:grid-cols-[200px_1fr_130px_110px] @table:grid-cols-[200px_1fr_130px_110px] gap-2.5 @table:items-center ${
        isSelected
          ? "bg-[var(--accent-primary-subtle)]/40 border-l-2 border-l-[var(--accent-primary)]"
          : "bg-[var(--bg-primary)] hover:bg-[var(--bg-secondary)]"
      }`}
    >
      {/* Cell 1: Sender Profile */}
      <div role="cell" className="flex items-center gap-3 min-w-0">
        <div className="w-8 h-8 rounded-full bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--border-subtle)] flex items-center justify-center font-mono text-xs font-semibold shrink-0 group-hover:border-[var(--accent-primary)] transition-colors">
          {initial}
        </div>
        <div className="flex flex-col truncate min-w-0">
          <span className="font-body text-xs font-semibold text-[var(--text-primary)] truncate">
            {senderName}
          </span>
          <span className="font-mono text-[10px] text-[var(--text-muted)] truncate">
            {senderEmail}
          </span>
        </div>
      </div>

      {/* Cell 2: Subject & Snippet */}
      <div role="cell" className="flex flex-col truncate min-w-0 pr-2">
        <span className="font-body text-sm font-medium text-[var(--text-primary)] truncate group-hover:font-semibold">
          {email.subject || "(No Subject)"}
        </span>
        <span className="font-body text-xs text-[var(--text-secondary)] truncate opacity-80">
          {email.snippet || ""}
        </span>
      </div>

      {/* Cell 3: Category Badge */}
      <div role="cell" className="flex items-center shrink-0">
        <Badge
          category={email.category}
          isProtected={email.isProtected}
          protectedCategory={email.protectedCategory}
          size="sm"
        />
      </div>

      {/* Cell 4: Received Timestamp */}
      <div
        role="cell"
        className="flex items-center @[900px]:justify-end text-[11px] font-mono text-[var(--text-muted)] shrink-0 transition-colors duration-150 group-hover:text-[var(--text-secondary)]"
      >
        <time dateTime={email.receivedAt}>{dateFormatted}</time>
      </div>
    </div>
  );
}


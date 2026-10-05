import { useState } from "react";
import { NavLink } from "react-router-dom";
import {
  Inbox,
  ShieldAlert,
  Reply,
  BarChart3,
  History,
  Sliders,
  Settings,
  ChevronLeft,
  ChevronRight,
  Flame,
} from "lucide-react";
import { NAV_ITEMS } from "../../utils/constants.js";

const ICON_MAP = {
  Inbox,
  ShieldAlert,
  Reply,
  BarChart3,
  History,
  Sliders,
  Settings,
};

export default function Sidebar() {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem("inforge_sidebar_collapsed") === "true";
    } catch {
      return false;
    }
  });

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("inforge_sidebar_collapsed", String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  return (
    <aside
      role="navigation"
      aria-label="Main Navigation"
      className={`hidden md:flex flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-primary)] transition-[width] duration-200 ease-out select-none ${
        collapsed ? "w-16" : "w-64"
      }`}
    >
      {/* Brand Header */}
      <div className="h-16 flex items-center justify-between px-4 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-3 overflow-hidden">
          <div className="btn-notch w-8 h-8 bg-[var(--accent-primary)] flex items-center justify-center text-white shrink-0 shadow-sm">
            <Flame className="w-5 h-5" />
          </div>
          {!collapsed && (
            <div className="flex flex-col truncate">
              <span className="font-display font-semibold text-base text-[var(--text-primary)] tracking-tight">
                InForge
              </span>
              <span className="font-mono text-xs text-[var(--text-muted)] tracking-wider uppercase">
                Safety Engine
              </span>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="touch-target p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-secondary)] transition-colors cursor-pointer"
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 py-4 px-2 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = ICON_MAP[item.iconName] || Inbox;

          return (
            <NavLink
              key={item.id}
              to={item.path}
              aria-label={item.label}
              title={collapsed ? item.label : undefined}
              className={({ isActive }) =>
                `btn-notch flex items-center gap-3 px-3 py-2.5 min-h-[44px] text-sm font-medium transition-colors ${
                  isActive
                    ? "bg-[var(--accent-primary-subtle)] text-[var(--accent-primary)] font-semibold"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-secondary)]"
                } ${collapsed ? "justify-center" : ""}`
              }
            >
              <Icon className="w-5 h-5 shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </NavLink>
          );
        })}
      </nav>

      {/* System Status Footer */}
      <div className="p-3 border-t border-[var(--border-subtle)]">
        {!collapsed ? (
          <div className="tag-notch flex items-center gap-2 px-2 py-1.5 bg-[var(--bg-secondary)] text-xs text-[var(--text-muted)]">
            <span className="status-dot status-dot--safe" />
            <span className="truncate font-mono">Guards Active</span>
          </div>
        ) : (
          <div className="flex justify-center" title="Guards Active">
            <span className="status-dot status-dot--safe" />
          </div>
        )}
      </div>
    </aside>
  );
}

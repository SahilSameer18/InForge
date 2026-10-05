import { NavLink } from "react-router-dom";
import { Inbox, ShieldAlert, Reply, BarChart3, History, Sliders, Settings } from "lucide-react";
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

export default function MobileNav() {
  return (
    <nav
      role="navigation"
      aria-label="Mobile Navigation"
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[var(--bg-primary)] border-t border-[var(--border-subtle)] safe-bottom backdrop-blur-md"
    >
      <div className="grid grid-cols-7 items-center justify-around h-14">
        {NAV_ITEMS.map((item) => {
          const Icon = ICON_MAP[item.iconName] || Inbox;

          return (
            <NavLink
              key={item.id}
              to={item.path}
              className={({ isActive }) =>
                `touch-target flex flex-col items-center justify-center text-xs font-medium transition-colors ${
                  isActive
                    ? "text-[var(--accent-primary)] font-semibold"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`
              }
            >
              <Icon className="w-5 h-5 mb-0.5" />
              <span className="truncate max-w-[56px] text-center">{item.shortLabel || item.label}</span>
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
}

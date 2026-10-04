import { useState, useRef, useEffect } from "react";
import { Sun, Moon, LogOut, ChevronDown, Mail } from "lucide-react";
import { useAuth } from "../../hooks/useAuth.js";
import { useTheme } from "../../hooks/useTheme.js";
import { useSync } from "../../hooks/useSync.js";
import SyncIndicator from "./SyncIndicator.jsx";
import { SkeletonAuth } from "../ui/Skeleton.jsx";

export default function Header({ pageTitle = "Inbox", asHeading = false }) {
  const { user, account, logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const { isSyncing } = useSync();
  const [menuOpen, setMenuOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const menuRef = useRef(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event) {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <header
      role="banner"
      className="h-16 border-b border-[var(--border-subtle)] bg-[var(--bg-primary)] px-4 md:px-6 flex items-center justify-between sticky top-0 z-30 select-none"
    >
      {/* Left: Active Page Title */}
      <div className="flex items-center gap-3">
        {/* Pages render their own h1; the header title is a heading only where a page has none. */}
        {asHeading ? (
          <h1 className="font-display font-semibold text-lg md:text-xl text-[var(--text-primary)] tracking-tight">
            {pageTitle}
          </h1>
        ) : (
          <p className="font-display font-semibold text-lg md:text-xl text-[var(--text-primary)] tracking-tight">
            {pageTitle}
          </p>
        )}
      </div>

      {/* Right: Sync Indicator, Theme Toggle & Account Menu */}
      <div className="flex items-center gap-2 md:gap-4">
        {/* Mailbox Sync Indicator */}
        <div className="hidden sm:block">
          <SyncIndicator
            status={isSyncing ? "syncing" : account?.status === "CONNECTED" ? "safe" : "idle"}
            label={isSyncing ? "Syncing Mailbox..." : account?.status === "CONNECTED" ? "Sync Active" : "Sync Idle"}
          />
        </div>

        {/* Theme Toggle Button */}
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
          className="touch-target p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-secondary)] transition-colors cursor-pointer"
        >
          {isDark ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
        </button>

        {/* Account Switcher & User Avatar */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            aria-haspopup="true"
            className="touch-target flex items-center gap-2 p-1.5 rounded-lg hover:bg-[var(--bg-secondary)] transition-colors cursor-pointer"
          >
            <div className="w-8 h-8 rounded-full bg-[var(--steel-subtle)] text-[var(--steel)] flex items-center justify-center font-mono text-xs font-semibold uppercase border border-[var(--border-subtle)]">
              {user?.email ? user.email.charAt(0) : "U"}
            </div>
            <div className="hidden lg:flex flex-col text-left max-w-[140px]">
              <span className="text-xs font-medium text-[var(--text-primary)] truncate">
                {user?.email || "Account"}
              </span>
              <span className="text-xs font-mono text-[var(--text-muted)] truncate">
                {account?.status || "Standard"}
              </span>
            </div>
            <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)] hidden sm:block" />
          </button>

          {/* Account Dropdown Menu */}
          {menuOpen && (
            <div className="absolute right-0 mt-2 w-64 rounded-xl panel p-2 shadow-lg border border-[var(--border-subtle)] z-50 animate-in fade-in-50 duration-100">
              <div className="px-3 py-2 border-b border-[var(--border-subtle)]">
                <p className="text-xs font-medium text-[var(--text-primary)] truncate">
                  {user?.email}
                </p>
                <p className="text-xs text-[var(--text-muted)] flex items-center gap-1.5 mt-0.5 font-mono">
                  <span className="status-dot status-dot--safe" />
                  Protected Account
                </p>
              </div>

              <div className="py-1">
                <div className="px-3 py-1.5 text-xs font-mono uppercase text-[var(--text-muted)] tracking-wider">
                  Active Mailbox
                </div>
                <div className="flex items-center gap-2 px-3 py-2 text-xs rounded-lg bg-[var(--bg-secondary)] text-[var(--text-primary)]">
                  <Mail className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
                  <span className="truncate">{user?.email || "Primary Mailbox"}</span>
                </div>
              </div>

              <div className="pt-1 border-t border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={async () => {
                    setMenuOpen(false);
                    setIsLoggingOut(true);
                    try {
                      await logout();
                    } finally {
                      setIsLoggingOut(false);
                    }
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-[var(--rust)] hover:bg-[var(--bg-secondary)] transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {isLoggingOut && (
        <div className="fixed inset-0 z-50">
          <SkeletonAuth
            message="Terminating session & clearing cryptographic state..."
            subMessage="Invalidating JWT tokens and purging cached metadata"
          />
        </div>
      )}
    </header>
  );
}

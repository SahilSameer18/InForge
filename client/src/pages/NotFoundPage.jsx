import { Link } from "react-router-dom";
import { ArrowLeft, Home, Inbox } from "lucide-react";
import { useAuth } from "../hooks/useAuth.js";

/**
 * Accessible 404 Not Found Page.
 * Styled with Forge design tokens and provides 1-click return pathways.
 */
export function NotFoundPage() {
  const { isAuthenticated } = useAuth();

  return (
    <div className="min-h-[70vh] flex items-center justify-center p-4">
      <div className="w-full max-w-md panel p-8 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] text-center space-y-6 shadow-lg">
        <div className="space-y-2">
          <span className="font-mono text-5xl font-bold text-[var(--ember)]">
            404
          </span>
          <h1 className="font-display text-2xl font-bold text-[var(--text-primary)] tracking-tight">
            Route Not Found
          </h1>
          <p className="font-body text-xs text-[var(--text-secondary)] leading-relaxed">
            The page you requested does not exist or has been relocated to preserve system invariants.
          </p>
        </div>

        <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
          <Link
            to="/"
            className="w-full sm:w-auto bg-[var(--bg-secondary)] hover:bg-[var(--bg-tertiary)] text-[var(--text-primary)] border border-[var(--border-subtle)] px-4 py-2.5 rounded-lg text-xs font-medium transition-colors flex items-center justify-center gap-2 touch-target stamp-press"
          >
            <Home className="w-4 h-4" />
            <span>Return to Home</span>
          </Link>

          {isAuthenticated ? (
            <Link
              to="/inbox"
              className="w-full sm:w-auto btn-primary px-4 py-2.5 rounded-lg text-xs font-medium flex items-center justify-center gap-2 touch-target stamp-press"
            >
              <Inbox className="w-4 h-4" />
              <span>Go to Mailbox</span>
            </Link>
          ) : (
            <Link
              to="/login"
              className="w-full sm:w-auto btn-primary px-4 py-2.5 rounded-lg text-xs font-medium flex items-center justify-center gap-2 touch-target stamp-press"
            >
              <span>Sign In</span>
              <ArrowLeft className="w-4 h-4 rotate-180" />
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

export default NotFoundPage;



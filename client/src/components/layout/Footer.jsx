import { Link } from "react-router-dom";
import { Flame, ShieldCheck, Lock, CheckCircle2 } from "lucide-react";

function GithubIcon({ className = "w-3.5 h-3.5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
    </svg>
  );
}

/**
 * Public Marketing Footer.
 * Displays brand identity, security invariant certifications,
 * system health status, and external links.
 */
export function Footer() {
  return (
    <footer className="w-full border-t border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 text-[var(--text-secondary)] pt-12 pb-[calc(3rem+env(safe-area-inset-bottom))] px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-8">
        {/* Top Grid: Brand & Security Certifications */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
          {/* Brand Column */}
          <div className="md:col-span-2 space-y-3">
            <div className="flex items-center gap-2.5">
              <div className="btn-notch w-7 h-7 bg-[var(--accent-primary)] flex items-center justify-center text-white shadow-sm">
                <Flame className="w-4 h-4" />
              </div>
              <span className="font-display font-bold text-lg text-[var(--text-primary)]">
                InForge
              </span>
            </div>
            <p className="font-body text-xs text-[var(--text-secondary)] max-w-sm leading-relaxed">
              Production-grade event-driven Gmail safety platform. Built on deterministic guardrails, zero-persistence email body streaming, and immutable audit logs.
            </p>
            <div className="flex items-center gap-2 pt-1">
              <span className="status-dot status-dot--safe" />
              <span className="font-mono text-xs text-[var(--text-primary)]">
                Safety Engine Core: Active & Guaranteed
              </span>
            </div>
          </div>

          {/* Architecture Pillars */}
          <div className="space-y-3">
            <h4 className="font-display font-semibold text-xs text-[var(--text-primary)] uppercase tracking-wider">
              Safety Invariants
            </h4>
            <ul className="space-y-2 text-xs font-mono text-[var(--text-muted)]">
              <li className="flex items-center gap-2">
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--steel)]" />
                <span>Zero-Persistence Body</span>
              </li>
              <li className="flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 text-[var(--steel)]" />
                <span>AES-256-GCM Token Vault</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-[var(--steel)]" />
                <span>Rule 1 Precedence</span>
              </li>
            </ul>
          </div>

          {/* Quick Links */}
          <div className="space-y-3">
            <h4 className="font-display font-semibold text-xs text-[var(--text-primary)] uppercase tracking-wider">
              Resources
            </h4>
            <ul className="space-y-2 text-xs font-body">
              <li>
                <Link to="/how-it-works" className="tap-link hover:text-[var(--text-primary)] transition-colors">
                  How It Works
                </Link>
              </li>
              <li>
                <Link to="/terms" className="tap-link hover:text-[var(--text-primary)] transition-colors">
                  Terms of Service
                </Link>
              </li>
              <li>
                <Link to="/privacy" className="tap-link hover:text-[var(--text-primary)] transition-colors">
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link to="/login" className="tap-link hover:text-[var(--text-primary)] transition-colors">
                  Connect Account
                </Link>
              </li>
              <li>
                <a
                  href="https://github.com/SahilSameer18/InForge"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tap-link hover:text-[var(--text-primary)] transition-colors gap-1.5"
                >
                  <GithubIcon className="w-3.5 h-3.5" />
                  <span>GitHub Repository</span>
                </a>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Hairline & Copyright */}
        <div className="pt-6 border-t border-[var(--border-subtle)] flex flex-col sm:flex-row items-center justify-between gap-4 text-xs font-mono text-[var(--text-muted)]">
          <p>© {new Date().getFullYear()} InForge. Built with React 19, Tailwind v4 & Express 5.</p>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-center">
            <span>Cannot permanently delete mail</span>
            <span className="hidden sm:inline" aria-hidden="true">•</span>
            <span>Fail-Closed Security</span>
          </div>
        </div>
      </div>
    </footer>
  );
}

export default Footer;

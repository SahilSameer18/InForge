import { Sparkles, ShieldCheck, Flame, RefreshCw } from "lucide-react";

/**
 * Primitive Skeleton element supporting luxury Forge styling and custom shapes.
 */
export function Skeleton({
  variant = "rounded",
  width,
  height,
  className = "",
  style = {},
}) {
  let shapeClass = "rounded-lg";
  if (variant === "circular") shapeClass = "rounded-full";
  if (variant === "text") shapeClass = "rounded h-4";
  if (variant === "rectangular") shapeClass = "rounded-none";

  return (
    <div
      className={`skeleton-pulse bg-[var(--border-subtle)] ${shapeClass} ${className}`}
      style={{
        width,
        height,
        ...style,
      }}
      aria-hidden="true"
    />
  );
}

/**
 * Luxury Skeleton Message Banner.
 * Displays custom state messages with dynamic Forge glow and pulse indicators.
 */
export function SkeletonMessage({
  message = "Decrypting mailbox streams...",
  subMessage = "Deterministic safety policies active",
  icon: IconComponent = Sparkles,
  badgeText = "Forge Engine",
  className = "",
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`panel p-4 rounded-xl border border-[var(--border-subtle)] flex items-center justify-between gap-4 shadow-sm ${className}`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className="relative flex items-center justify-center shrink-0">
          <span className="status-dot status-dot--pending" />
        </div>
        <div className="flex flex-col min-w-0">
          <span className="font-display font-medium text-xs text-[var(--text-primary)] tracking-tight truncate">
            {message}
          </span>
          {subMessage && (
            <span className="font-mono text-[10px] text-[var(--text-muted)] tracking-wider truncate">
              {subMessage}
            </span>
          )}
        </div>
      </div>

      <div className="tag-notch hidden sm:flex items-center gap-1.5 px-2.5 py-1 bg-[var(--bg-primary)] border border-[var(--border-subtle)] text-[10px] font-mono text-[var(--accent-primary)] shrink-0">
        <IconComponent className="w-3 h-3 text-[var(--accent-primary)]" />
        <span>{badgeText}</span>
      </div>
    </div>
  );
}

/**
 * Dual-Layout Email Row Skeleton.
 * Exactly mirrors the 4-column desktop and stacked mobile card dimensions of EmailRow (Zero CLS).
 */
export function SkeletonRow({ index = 0 }) {
  return (
    <div
      className="p-4 border-b border-[var(--border-subtle)] bg-[var(--bg-primary)] flex flex-col @[900px]:grid @table:grid @[900px]:grid-cols-[200px_1fr_130px_110px] @table:grid-cols-[200px_1fr_130px_110px] gap-3 @table:items-center animate-in fade-in duration-200"
      style={{ animationDelay: `${index * 50}ms` }}
      aria-hidden="true"
    >
      {/* Sender Column */}
      <div className="flex items-center gap-3">
        <Skeleton variant="circular" className="w-8 h-8 shrink-0" />
        <div className="space-y-1.5 flex-1 min-w-0">
          <Skeleton className="h-3.5 w-24 max-w-full" />
          <Skeleton className="h-2.5 w-32 max-w-full" />
        </div>
      </div>

      {/* Subject & Snippet Column */}
      <div className="space-y-1.5 flex-1 min-w-0">
        <Skeleton className="h-4 w-4/5 max-w-md" />
        <Skeleton className="h-3 w-11/12 max-w-lg opacity-60" />
      </div>

      {/* Badge / Category Column */}
      <div className="flex items-center">
        <Skeleton className="h-6 w-24 tag-notch" />
      </div>

      {/* Date Column */}
      <div className="flex items-center @table:justify-end">
        <Skeleton className="h-3 w-16" />
      </div>
    </div>
  );
}

/**
 * Multi-Row Skeleton Table with customizable banner message.
 */
export function SkeletonTable({
  count = 6,
  message = "Loading mailbox streams...",
  subMessage = "Synchronizing live headers via Google API",
  showHeader = true,
  className = "",
}) {
  return (
    <div className={`space-y-3 ${className}`} aria-busy="true" aria-live="polite">
      {message && (
        <SkeletonMessage message={message} subMessage={subMessage} />
      )}

      <div className="panel rounded-xl overflow-hidden border border-[var(--border-subtle)] shadow-sm">
        {showHeader && (
          <div className="hidden @table:grid @table:grid-cols-[200px_1fr_130px_110px] gap-3 px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)]">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-3 w-12 justify-self-end" />
          </div>
        )}

        {Array.from({ length: count }).map((_, i) => (
          <SkeletonRow key={`skeleton-row-${i}`} index={i} />
        ))}
      </div>
    </div>
  );
}

/**
 * Luxury Skeleton specifically designed for the Email Detail Drawer
 * while streaming email bodies in-memory (Zero Persistence).
 */
export function SkeletonDrawer({
  message = "Streaming encrypted body in-memory...",
  subMessage = "Zero database persistence active",
  className = "",
}) {
  return (
    <div
      className={`p-6 space-y-6 animate-in fade-in duration-200 ${className}`}
      aria-busy="true"
      aria-live="polite"
    >
      {/* Custom Context Message Banner */}
      {message && (
        <SkeletonMessage
          message={message}
          subMessage={subMessage}
          icon={ShieldCheck}
          badgeText="Live Memory Stream"
        />
      )}

      {/* Header Profile Section */}
      <div className="flex items-start justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-3">
          <Skeleton variant="circular" className="w-12 h-12 shrink-0" />
          <div className="space-y-2">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-3 w-48 opacity-60" />
          </div>
        </div>
        <Skeleton className="h-6 w-20 tag-notch" />
      </div>

      {/* Security Classification Pills */}
      <div className="flex items-center gap-2">
        <Skeleton className="h-6 w-28 tag-notch" />
        <Skeleton className="h-6 w-32 tag-notch" />
      </div>

      {/* Subject Placeholder */}
      <div className="space-y-2">
        <Skeleton className="h-6 w-4/5" />
        <Skeleton className="h-3 w-32 font-mono" />
      </div>

      {/* Simulated Body Content Paragraphs */}
      <div className="space-y-3 pt-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-11/12" />
        <Skeleton className="h-4 w-4/5" />
        <div className="py-2" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-4 w-5/6" />
      </div>

      {/* Simulated Action Buttons */}
      <div className="pt-6 border-t border-[var(--border-subtle)] flex items-center gap-3">
        <Skeleton className="h-10 w-28 rounded-lg" />
        <Skeleton className="h-10 w-24 rounded-lg" />
      </div>
    </div>
  );
}

/**
 * Luxury Skeleton Shell for ProtectedRoute & initial app boot.
 */
export function SkeletonShell({
  message = "Verifying cryptographic session...",
  subMessage = "Authenticating against encrypted token vault",
}) {
  return (
    <div
      className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] flex"
      aria-busy="true"
      aria-live="polite"
    >
      {/* Sidebar Skeleton (desktop) */}
      <div className="hidden md:flex flex-col w-64 border-r border-[var(--border-subtle)] p-4 space-y-6 bg-[var(--bg-secondary)]">
        <div className="flex items-center gap-2">
          <Skeleton variant="circular" className="w-8 h-8 bg-[var(--accent-primary)] opacity-80" />
          <Skeleton className="h-5 w-24" />
        </div>
        <div className="space-y-3 pt-4">
          <Skeleton className="h-10 w-full rounded-lg" />
          <Skeleton className="h-10 w-full rounded-lg" />
          <Skeleton className="h-10 w-full rounded-lg" />
          <Skeleton className="h-10 w-full rounded-lg" />
        </div>
      </div>

      {/* Main Workspace Skeleton */}
      <div className="flex-1 flex flex-col min-w-0">
        <div className="h-16 border-b border-[var(--border-subtle)] px-6 flex items-center justify-between bg-[var(--bg-secondary)]">
          <Skeleton className="h-6 w-36" />
          <div className="flex items-center space-x-3">
            <Skeleton variant="circular" className="w-8 h-8" />
            <Skeleton className="h-8 w-24 rounded-lg" />
          </div>
        </div>

        <div className="flex-1 p-6 space-y-4 max-w-6xl mx-auto w-full">
          <SkeletonMessage
            message={message}
            subMessage={subMessage}
            icon={ShieldCheck}
            badgeText="Session Vault"
          />
          <SkeletonTable count={5} showHeader={true} message="" />
        </div>
      </div>
    </div>
  );
}

/**
 * Luxury Skeleton Auth Card for login, logout, and account-switching transitions.
 */
export function SkeletonAuth({
  message = "Authenticating session...",
  subMessage = "Connecting with Google OAuth API",
}) {
  return (
    <div
      className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] flex items-center justify-center p-4 selection:bg-[var(--accent-primary-subtle)]"
      aria-busy="true"
      aria-live="polite"
    >
      <div className="w-full max-w-md panel p-8 flex flex-col items-center text-center space-y-6 border border-[var(--border-subtle)] shadow-xl bg-[var(--bg-primary)]/90 backdrop-blur-md rounded-2xl">
        {/* Brand Flame */}
        <div className="w-14 h-14 rounded-2xl bg-[var(--accent-primary)] flex items-center justify-center text-white shadow-lg">
          <Flame className="w-8 h-8" />
        </div>

        <div className="space-y-2 w-full flex flex-col items-center">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-64 opacity-70" />
        </div>

        {/* Custom Context Message */}
        <SkeletonMessage
          message={message}
          subMessage={subMessage}
          icon={RefreshCw}
          badgeText="Security Vault"
          className="w-full text-left"
        />

        <div className="w-full pt-2">
          <Skeleton className="h-12 w-full rounded-xl" />
        </div>

        <div className="pt-2 flex items-center justify-center gap-2 text-xs font-mono text-[var(--text-muted)]">
          <ShieldCheck className="w-4 h-4 text-[var(--steel)]" />
          <span>AES-256-GCM Cryptographic Protection</span>
        </div>
      </div>
    </div>
  );
}

/**
 * Compact Sync Skeleton for live progress feedback.
 */
export function SkeletonSync({
  message = "Syncing with Gmail API...",
  subMessage = "Processing delta events",
}) {
  return (
    <div
      className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] flex items-center gap-3"
      aria-busy="true"
      aria-live="polite"
    >
      <RefreshCw className="w-4 h-4 text-[var(--accent-primary)] animate-spin shrink-0" />
      <div className="flex flex-col min-w-0">
        <span className="font-display font-medium text-xs text-[var(--text-primary)] truncate">
          {message}
        </span>
        {subMessage && (
          <span className="font-mono text-[10px] text-[var(--text-muted)] truncate">
            {subMessage}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Skeleton loader for AI Proposal Cards in Triage Hub (Zero CLS).
 */
export function SkeletonProposalCard({ index = 0 }) {
  return (
    <div
      className="panel-raised rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-5 sm:p-6 flex flex-col justify-between space-y-5 animate-in fade-in duration-200"
      style={{ animationDelay: `${index * 60}ms` }}
      aria-hidden="true"
    >
      {/* Top Bar: Sender & Action Badge */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Skeleton variant="circular" className="w-8 h-8 shrink-0" />
          <div className="space-y-1.5">
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className="h-2.5 w-20" />
          </div>
        </div>
        <Skeleton className="h-6 w-20 rounded-md" />
      </div>

      {/* Middle: Subject & Snippet */}
      <div className="space-y-2">
        <Skeleton className="h-4 w-4/5 max-w-sm" />
        <Skeleton className="h-3 w-11/12 opacity-70" />
      </div>

      {/* AI Reasoning Enclave */}
      <div className="p-3.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-2">
        <div className="flex items-center gap-1.5">
          <Skeleton className="w-3.5 h-3.5 rounded-full" />
          <Skeleton className="h-3 w-24" />
        </div>
        <Skeleton className="h-3 w-5/6 opacity-80" />
      </div>

      {/* Bottom Signals & Actions */}
      <div className="pt-2 flex items-center justify-between border-t border-[var(--border-subtle)]">
        <div className="flex items-center gap-2">
          <Skeleton className="h-5 w-16 rounded" />
          <Skeleton className="h-5 w-16 rounded" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-8 w-18 rounded-md" />
          <Skeleton className="h-8 w-28 rounded-md" />
        </div>
      </div>
    </div>
  );
}

/**
 * Grid of Skeleton Proposal Cards.
 */
export function SkeletonProposalGrid({ count = 4 }) {
  return (
    <div
      className="grid grid-cols-1 md:grid-cols-2 gap-4 lg:gap-6"
      aria-busy="true"
      aria-live="polite"
    >
      {Array.from({ length: count }).map((_, i) => (
        <SkeletonProposalCard key={i} index={i} />
      ))}
    </div>
  );
}

export default Skeleton;



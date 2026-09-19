import { Sparkles } from "lucide-react";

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
  className = "",
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`panel p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] flex items-center justify-between gap-4 ${className}`}
    >
      <div className="flex items-center gap-3">
        <div className="relative flex items-center justify-center">
          <span className="status-dot status-dot--pending" />
        </div>
        <div className="flex flex-col">
          <span className="font-display font-medium text-xs text-[var(--text-primary)] tracking-tight">
            {message}
          </span>
          {subMessage && (
            <span className="font-mono text-[10px] text-[var(--text-muted)] tracking-wider">
              {subMessage}
            </span>
          )}
        </div>
      </div>

      <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--bg-primary)] border border-[var(--border-subtle)] text-[10px] font-mono text-[var(--ember)]">
        <Sparkles className="w-3 h-3 text-[var(--ember)] animate-pulse" />
        <span>Forge Engine</span>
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
      className="p-4 border-b border-[var(--border-subtle)] bg-[var(--bg-primary)] flex flex-col @[900px]:grid @[900px]:grid-cols-[200px_1fr_130px_110px] gap-3 @[900px]:items-center animate-in fade-in duration-200"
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
        <Skeleton className="h-6 w-24 rounded-full" />
      </div>

      {/* Date Column */}
      <div className="flex items-center @[900px]:justify-end">
        <Skeleton className="h-3 w-16" />
      </div>
    </div>
  );
}

/**
 * Multi-Row Skeleton Table with optional custom banner message.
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

      <div className="panel rounded-xl overflow-hidden border border-[var(--border-subtle)] shadow-sm bg-[var(--bg-primary)]">
        {showHeader && (
          <div className="hidden @[900px]:grid @[900px]:grid-cols-[200px_1fr_130px_110px] gap-3 px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)]">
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

export default Skeleton;

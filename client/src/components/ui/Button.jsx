import { Loader2 } from "lucide-react";

/**
 * Luxury Button primitive adhering to The Forge design system.
 * Features 60 FPS GPU micro-interactions (.stamp-press), >=44px mobile touch ergonomics,
 * and built-in loading states.
 */
export function Button({
  children,
  variant = "primary", // primary | secondary | outline | ghost | danger | destructive
  size = "md", // sm | md | lg
  isLoading = false,
  loading = false, // Alias for isLoading
  disabled = false,
  className = "",
  type = "button",
  onClick,
  ...props
}) {
  const isButtonLoading = isLoading || Boolean(loading);
  const baseClasses =
    "btn-notch inline-flex items-center justify-center gap-2 font-medium font-body transition-colors cursor-pointer select-none touch-target stamp-press disabled:opacity-50 disabled:pointer-events-none disabled:cursor-not-allowed";

  let variantClasses = "btn-primary";
  if (variant === "secondary") {
    variantClasses =
      "bg-[var(--bg-secondary)] hover:bg-[var(--bg-tertiary)] text-[var(--text-primary)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)]";
  } else if (variant === "outline") {
    variantClasses =
      "bg-transparent hover:bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)]";
  } else if (variant === "ghost") {
    variantClasses =
      "bg-transparent hover:bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]";
  } else if (variant === "danger" || variant === "destructive") {
    variantClasses =
      "bg-[var(--rust)] hover:opacity-90 text-white shadow-sm";
  }

  let sizeClasses = "px-4 py-2 text-sm";
  if (size === "sm") {
    sizeClasses = "px-3 py-1.5 text-xs";
  } else if (size === "lg") {
    sizeClasses = "px-6 py-3 text-base";
  }

  return (
    <button
      type={type}
      disabled={disabled || isButtonLoading}
      onClick={onClick}
      className={`${baseClasses} ${variantClasses} ${sizeClasses} ${className}`}
      {...props}
    >
      {isButtonLoading && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
      {children}
    </button>
  );
}

export default Button;

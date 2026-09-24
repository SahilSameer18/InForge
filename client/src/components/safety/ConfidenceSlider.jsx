import { useState } from "react";
import { Sliders, Sparkles } from "lucide-react";

/**
 * Component: ConfidenceSlider.jsx
 *
 * Accessible slider for configuring the AI confidence threshold required
 * for autonomous classification vs requiring human-in-the-loop approval.
 */
export default function ConfidenceSlider({
  value = 0.9,
  onChange,
  disabled = false,
  min = 0.5,
  max = 0.99,
  step = 0.01,
  label = "Minimum AI Confidence Threshold",
}) {
  const [internalValue, setInternalValue] = useState(value);
  const [prevValue, setPrevValue] = useState(value);

  if (value !== prevValue) {
    setPrevValue(value);
    setInternalValue(value);
  }

  const percentage = Math.round(internalValue * 100);

  const handleChange = (e) => {
    const val = parseFloat(e.target.value);
    setInternalValue(val);
  };

  const handleCommit = () => {
    if (onChange && internalValue !== value) {
      onChange(internalValue);
    }
  };

  return (
    <div className="space-y-3">
      {/* Label & Value Badge */}
      <div className="flex items-center justify-between">
        <label
          htmlFor="confidence-slider"
          className="font-display font-medium text-xs sm:text-sm text-[var(--text-primary)] flex items-center gap-2"
        >
          <Sliders className="w-3.5 h-3.5 text-[var(--brass)]" />
          <span>{label}</span>
        </label>

        <span
          className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg border border-[var(--brass)]/30 bg-[var(--brass-subtle)] text-[var(--brass)]"
          aria-live="polite"
        >
          {percentage}% Confidence
        </span>
      </div>

      {/* Slider Input with accessible touch targets */}
      <div className="relative flex items-center py-2 min-h-[44px]">
        <input
          id="confidence-slider"
          type="range"
          min={min}
          max={max}
          step={step}
          value={internalValue}
          onChange={handleChange}
          onMouseUp={handleCommit}
          onTouchEnd={handleCommit}
          onKeyUp={(e) => {
            if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "PageUp", "PageDown"].includes(e.key)) {
              handleCommit();
            }
          }}
          disabled={disabled}
          role="slider"
          aria-valuemin={Math.round(min * 100)}
          aria-valuemax={Math.round(max * 100)}
          aria-valuenow={percentage}
          aria-valuetext={`${percentage} percent confidence threshold`}
          aria-label={label}
          className="w-full h-2 bg-[var(--bg-tertiary)] rounded-lg appearance-none cursor-pointer accent-[var(--accent-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/50 disabled:opacity-50 disabled:cursor-not-allowed"
        />
      </div>

      {/* Explanatory Caption */}
      <div className="flex items-start gap-1.5 text-[11px] text-[var(--text-muted)] leading-relaxed">
        <Sparkles className="w-3.5 h-3.5 text-[var(--brass)] shrink-0 mt-0.5" />
        <span>
          AI proposals scoring below <strong className="text-[var(--text-primary)] font-mono">{percentage}%</strong> confidence
          are automatically gated to <code className="font-mono text-[10px] px-1 py-0.5 rounded bg-[var(--bg-secondary)] text-[var(--brass)]">REQUIRE_APPROVAL</code>,
          preventing automated mutations on ambiguous messages.
        </span>
      </div>
    </div>
  );
}

import { ThemeProvider, useTheme } from "./context/ThemeContext.jsx";

function ForgeFoundationDemo() {
  const { theme, toggleTheme } = useTheme();

  return (
    <div className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] transition-colors duration-150 flex flex-col items-center justify-center p-6 selection:bg-[var(--ember-subtle)]">
      <div className="w-full max-w-lg panel p-8 flex flex-col items-center text-center space-y-6 shadow-sm border border-[var(--border-subtle)]">
        <div className="flex items-center space-x-3">
          <span className="status-dot status-dot--safe" />
          <span className="font-mono text-xs text-[var(--text-muted)] tracking-wider uppercase">
            System Foundation Active
          </span>
        </div>

        <div className="space-y-2">
          <h1 className="font-display text-4xl tracking-tight text-[var(--text-primary)]">
            The Forge
          </h1>
          <p className="font-body text-[var(--text-secondary)] text-sm max-w-sm">
            Event-driven Gmail safety and automation platform with deterministic policy guards.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-[var(--ember-subtle)] text-[var(--ember)]">
            <span className="status-dot status-dot--pending" />
            Needs Approval
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-[var(--steel-subtle)] text-[var(--steel)]">
            <span className="status-dot status-dot--safe" />
            Protected
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono text-[var(--brass)] bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
            98.5% Trust
          </span>
        </div>

        <div className="pt-4 flex items-center gap-4">
          <button
            type="button"
            onClick={toggleTheme}
            className="btn-primary touch-target cursor-pointer flex items-center gap-2"
          >
            <span>Toggle Theme ({theme})</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <ForgeFoundationDemo />
    </ThemeProvider>
  );
}



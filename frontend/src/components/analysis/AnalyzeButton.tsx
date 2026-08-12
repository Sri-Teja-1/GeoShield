import { Play, RotateCcw } from "lucide-react";
import type { AnalysisStatus } from "../../hooks/useAnalysis";
import { cn } from "../../lib/utils";

/** Full-width primary CTA with the loading sweep + SSE progress bar (§8). */
export function AnalyzeButton({
  status,
  progress,
  disabled,
  hint,
  onAnalyze,
  onReset,
}: {
  status: AnalysisStatus;
  progress: number; // 0–1, fraction of stages complete
  disabled: boolean;
  hint?: string | null;
  onAnalyze: () => void;
  onReset: () => void;
}) {
  const running = status === "running";
  const done = status === "done";
  const isDisabled = running || (disabled && status === "idle");

  return (
    <div>
      <button
        type="button"
        disabled={isDisabled}
        onClick={done ? onReset : onAnalyze}
        className={cn(
          "relative w-full overflow-hidden rounded-md px-xl py-3 text-label-lg font-medium text-on-primary transition-all duration-200",
          "bg-[linear-gradient(135deg,_var(--primary),_var(--primary-container))]",
          running ? "cursor-not-allowed opacity-90" : isDisabled && "cursor-not-allowed opacity-50",
        )}
      >
        {running && (
          <span
            className="absolute inset-0"
            style={{
              background: "linear-gradient(90deg, transparent, rgba(255,255,255,0.22), transparent)",
              animation: "button-sweep 1.5s linear infinite",
            }}
          />
        )}
        <span className="relative z-[1] inline-flex items-center justify-center gap-2">
          {!running && (done ? <RotateCcw size={14} /> : <Play size={14} />)}
          {running ? "Analyzing…" : done ? "Run new analysis" : "Analyze"}
        </span>
        {running && (
          <span className="absolute inset-x-0 bottom-0 h-0.5 bg-on-primary/20">
            <span
              className="block h-full bg-on-primary transition-all duration-300 ease-out"
              style={{ width: `${Math.round(progress * 100)}%` }}
            />
          </span>
        )}
      </button>
      {hint && status === "idle" && (
        <div className="mt-sm text-center font-mono text-label-sm tracking-[0.04em] text-on-surface-variant">{hint}</div>
      )}
    </div>
  );
}

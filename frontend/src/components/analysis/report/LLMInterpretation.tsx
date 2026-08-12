import { Cpu } from "lucide-react";
import type { AnalyzeResponse } from "../../../types/api";

/** Section 3 — LLM Interpretation (§10). Labeled model-generated, not ground truth. */
export function LLMInterpretation({ result }: { result: AnalyzeResponse }) {
  const showAlternatives =
    result.confidence < 4 && result.alternative_classes && result.alternative_classes.length > 0;

  return (
    <div className="fade-up rounded-md bg-surface-container-low">
      <div className="flex items-center gap-sm border-b border-outline-variant/15 px-xl py-lg">
        <Cpu size={14} className="text-primary" />
        <span className="font-mono text-label-md font-medium uppercase tracking-[0.12em] text-on-surface-variant">
          LLM Interpretation
        </span>
        <span className="rounded-sm border border-warning/25 bg-warning/10 px-2 py-0.5 font-mono text-label-sm uppercase tracking-[0.1em] text-warning">
          Model-generated
        </span>
      </div>

      <div className="max-h-80 overflow-y-auto p-xl">
        <p className="font-body text-body-sm leading-relaxed text-on-surface-variant">
          {result.reasoning || "No interpretation provided."}
        </p>

        {showAlternatives && (
          <div className="mt-lg border-t border-outline-variant/15 pt-lg">
            <div className="mb-sm font-mono text-label-sm uppercase tracking-[0.12em] text-on-surface-variant">
              Alternatives considered
            </div>
            <div className="font-mono text-label-md text-on-surface">
              [{result.alternative_classes!.map((c) => `"${c}"`).join(", ")}]
            </div>
          </div>
        )}

        <div className="mt-lg font-body text-label-sm text-on-surface-variant">
          Model-generated interpretation. Not ground truth.
        </div>
      </div>
    </div>
  );
}

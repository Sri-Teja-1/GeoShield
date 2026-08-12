import { Target } from "lucide-react";
import { HeadlineResult } from "./HeadlineResult";
import { VisualEvidence } from "./VisualEvidence";
import { LLMInterpretation } from "./LLMInterpretation";
import { PriorContext } from "./PriorContext";
import { PipelineTrace } from "./PipelineTrace";
import { EmptyState } from "../../ui/EmptyState";
import { Eyebrow } from "../../ui/Eyebrow";
import { Shimmer } from "../../ui/Shimmer";
import { PIPELINE_STAGES, type AnalysisState } from "../../../hooks/useAnalysis";
import { cn } from "../../../lib/utils";

interface ReportPanelProps extends AnalysisState {
  imageUrl: string | null;
  coords: { lat: number; lon: number } | null;
  radiusKm: number;
  timeWindowLabel: string;
}

/**
 * The always-run stages plus any conditional branches (cluster, targeted retry,
 * CLIP fallback) the agent actually entered, spliced in at their topological
 * position — so the demo shows the branching behavior live.
 */
function stageSequence(active: string | null, completed: Set<string>): string[] {
  const entered = (s: string) => completed.has(s) || active === s;
  const seq: string[] = [];
  for (const stage of PIPELINE_STAGES) {
    seq.push(stage);
    if (stage === "decide_cluster" && entered("cluster")) seq.push("cluster");
    if (stage === "classify") {
      if (entered("retry_vllm_targeted")) seq.push("retry_vllm_targeted");
      if (entered("clip_fallback")) seq.push("clip_fallback");
    }
  }
  return seq;
}

function StageProgress({ active, completed }: { active: string | null; completed: Set<string> }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-md bg-surface-container-low px-lg py-md font-mono text-label-sm">
      <span className="mr-sm tracking-[0.12em] text-on-surface-variant">STAGE</span>
      {stageSequence(active, completed).map((stage) => {
        const done = completed.has(stage);
        const current = active === stage && !done;
        return (
          <span
            key={stage}
            className={cn(
              "rounded-sm border px-2 py-1 tracking-[0.04em] transition-all duration-200",
              current
                ? "border-primary/30 bg-primary/10 text-primary"
                : done
                  ? "border-tertiary/20 bg-tertiary/10 text-tertiary"
                  : "border-outline-variant/15 bg-on-surface/[0.03] text-on-surface-variant/60",
            )}
          >
            {stage}
          </span>
        );
      })}
    </div>
  );
}

function SkeletonCard({ image = false, lines = 3 }: { image?: boolean; lines?: number }) {
  return (
    <div className="flex gap-lg rounded-md bg-surface-container-low p-xl">
      {image && <Shimmer className="h-28 w-40 flex-shrink-0 rounded-sm" />}
      <div className="flex-1 space-y-2.5">
        <Shimmer className="h-3 w-2/5" />
        {Array.from({ length: lines }).map((_, i) => (
          <Shimmer key={i} className="h-2.5" style={{ width: `${90 - i * 12}%` }} />
        ))}
      </div>
    </div>
  );
}

export function ReportPanel(props: ReportPanelProps) {
  const {
    status,
    activeStage,
    completedStages,
    populated,
    synthesizedDescription,
    patchDescriptions,
    retrievedContext,
    retrievalRelaxation,
    elapsedMs,
    result,
    error,
    imageUrl,
    coords,
    radiusKm,
    timeWindowLabel,
  } = props;

  if (status === "idle") {
    return (
      <div className="grid h-[calc(100vh-7rem)] place-items-center">
        <EmptyState
          icon={<Target size={48} strokeWidth={1.5} />}
          title="No analysis yet"
          subtext="Configure inputs on the left and run the pipeline. The report streams in section by section as the agent completes each stage."
        />
      </div>
    );
  }

  return (
    <div className="space-y-lg">
      <div className="flex items-center justify-between">
        <div>
          <Eyebrow>§ Report{result ? ` · ${result.analysis_id.slice(0, 8)}` : ""}</Eyebrow>
        </div>
      </div>

      <StageProgress active={activeStage} completed={completedStages} />

      {error && (
        <div className="rounded-md border border-danger/30 bg-danger/5 px-lg py-md font-body text-body-sm text-danger">
          Pipeline error: {error}
        </div>
      )}

      <div className="space-y-lg">
        {populated.has("headline") && result ? (
          <HeadlineResult result={result} imageUrl={imageUrl} coords={coords} timestamp={null} />
        ) : (
          <SkeletonCard image lines={3} />
        )}

        {populated.has("visual") ? (
          <VisualEvidence
            synthesizedDescription={synthesizedDescription}
            patchDescriptions={patchDescriptions}
            imageUrl={imageUrl}
          />
        ) : (
          <SkeletonCard lines={4} />
        )}

        {populated.has("interpretation") && result ? (
          <LLMInterpretation result={result} />
        ) : (
          <SkeletonCard lines={4} />
        )}

        {populated.has("priors") ? (
          <PriorContext
            retrieved={retrievedContext}
            radiusKm={radiusKm}
            timeWindowLabel={timeWindowLabel}
            relaxation={retrievalRelaxation}
          />
        ) : (
          <SkeletonCard lines={2} />
        )}

        {populated.has("trace") && result ? (
          <PipelineTrace result={result} elapsedMs={elapsedMs} numPatches={Math.max(1, patchDescriptions.length)} />
        ) : (
          <SkeletonCard lines={1} />
        )}
      </div>
    </div>
  );
}

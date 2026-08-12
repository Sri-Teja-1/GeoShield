/**
 * Drives a streaming analysis and maps SSE stage events onto the report's
 * progressive-reveal state (DESIGN.md §11). The Headline + LLM Interpretation
 * sections are held until the final `complete` event so a mid-pipeline verdict
 * (later overturned by a retry/fallback) never flashes.
 */

import { useCallback, useRef, useState } from "react";
import { analyzeStream } from "../lib/api";
import type { AnalyzeRequestInput, AnalyzeResponse, RetrievedContext } from "../types/api";

export type ReportSection = "headline" | "visual" | "interpretation" | "priors" | "trace";

export type AnalysisStatus = "idle" | "running" | "done" | "error";

/** Visible pipeline stages, in order (for the progress trace). */
export const PIPELINE_STAGES = [
  "validate",
  "preprocess",
  "decide_cluster",
  "describe_patches",
  "synthesize",
  "retrieve",
  "classify",
  "store",
  "format",
] as const;

// ASCII unit separator — matches backend describe.encode_indexed tagging.
const SEP = String.fromCharCode(31);

function decodePatch(tagged: string): { index: number; text: string } {
  const i = tagged.indexOf(SEP);
  if (i < 0) return { index: 0, text: tagged };
  return { index: Number(tagged.slice(0, i)) || 0, text: tagged.slice(i + 1) };
}

const SNIPPET_LEN = 240;

/**
 * The retrieve stage streams the agent's internal RetrievedAnalysis shape
 * (full `vllm_description`, no snippet); the final `complete` event carries the
 * API's RetrievedContext. Normalize the streamed form so prior cards render
 * identically in both phases.
 */
function toRetrievedContext(raw: unknown): RetrievedContext {
  const r = (raw ?? {}) as Record<string, unknown>;
  let snippet = typeof r.description_snippet === "string" ? r.description_snippet : "";
  if (!snippet && typeof r.vllm_description === "string") {
    const full = r.vllm_description.trim();
    snippet = full.length > SNIPPET_LEN ? `${full.slice(0, SNIPPET_LEN - 1).trimEnd()}…` : full;
  }
  return {
    analysis_id: String(r.analysis_id ?? ""),
    timestamp: String(r.timestamp ?? ""),
    lat: Number(r.lat ?? 0),
    lon: Number(r.lon ?? 0),
    distance_km: typeof r.distance_km === "number" ? r.distance_km : null,
    predicted_class: String(r.predicted_class ?? "unknown"),
    confidence: Number(r.confidence ?? 0),
    description_snippet: snippet,
    reasoning: typeof r.reasoning === "string" ? r.reasoning : "",
  };
}

export interface AnalysisState {
  status: AnalysisStatus;
  activeStage: string | null;
  completedStages: Set<string>;
  populated: Set<ReportSection>;
  synthesizedDescription: string | null;
  patchDescriptions: string[];
  retrievedContext: RetrievedContext[];
  retrievalRelaxation: string[];
  elapsedMs: number | null;
  result: AnalyzeResponse | null;
  error: string | null;
}

const INITIAL: AnalysisState = {
  status: "idle",
  activeStage: null,
  completedStages: new Set(),
  populated: new Set(),
  synthesizedDescription: null,
  patchDescriptions: [],
  retrievedContext: [],
  retrievalRelaxation: [],
  elapsedMs: null,
  result: null,
  error: null,
};

export function useAnalysis() {
  const [state, setState] = useState<AnalysisState>(INITIAL);
  const abortRef = useRef<AbortController | null>(null);
  const patchMap = useRef<Map<number, string>>(new Map());
  const startedAt = useRef<number>(0);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    patchMap.current = new Map();
    setState(INITIAL);
  }, []);

  const submit = useCallback(async (input: AnalyzeRequestInput) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    patchMap.current = new Map();
    startedAt.current = Date.now();
    setState({ ...INITIAL, status: "running" });

    try {
      await analyzeStream(
        input,
        (event) => {
          if (event.type === "stage_update") {
            const { stage, status, partial_result } = event.data;

            // Per-patch worker: collect descriptions live, don't treat as a stage.
            if (stage === "describe_single_patch") {
              const list = (partial_result?.patch_descriptions as string[] | undefined) ?? [];
              let received = false;
              for (const tagged of list) {
                const { index, text } = decodePatch(tagged);
                if (text) {
                  patchMap.current.set(index, text);
                  received = true;
                }
              }
              if (received) {
                // First real description un-shimmers Visual Evidence; later ones
                // stream in as they arrive.
                setState((prev) => ({
                  ...prev,
                  patchDescriptions: orderedPatches(patchMap.current),
                  populated: new Set<ReportSection>([...prev.populated, "visual"]),
                }));
              }
              return;
            }

            setState((prev) => {
              const completedStages = new Set(prev.completedStages);
              const populated = new Set(prev.populated);
              let activeStage = prev.activeStage;
              let synthesizedDescription = prev.synthesizedDescription;
              let retrievedContext = prev.retrievedContext;
              let retrievalRelaxation = prev.retrievalRelaxation;

              if (status === "in_progress") {
                activeStage = stage;
              } else if (status === "complete") {
                completedStages.add(stage);
                activeStage = stage;
                if (stage === "synthesize") {
                  synthesizedDescription =
                    (partial_result?.synthesized_description as string | undefined) ??
                    synthesizedDescription;
                  populated.add("visual");
                }
                // describe_patches is only the fan-out anchor — it completes
                // before any description exists, so it must not reveal the
                // Visual Evidence section.
                if (stage === "retrieve") {
                  const rawContext = partial_result?.retrieved_context as unknown[] | undefined;
                  retrievedContext = rawContext ? rawContext.map(toRetrievedContext) : retrievedContext;
                  retrievalRelaxation =
                    (partial_result?.retrieval_relaxation_applied as string[] | undefined) ??
                    retrievalRelaxation;
                  populated.add("priors");
                }
                // Headline + interpretation intentionally wait for `complete`.
              }

              return {
                ...prev,
                activeStage,
                completedStages,
                populated,
                synthesizedDescription,
                retrievedContext,
                retrievalRelaxation,
                patchDescriptions: orderedPatches(patchMap.current),
              };
            });
          } else if (event.type === "complete") {
            const result = event.data;
            setState((prev) => ({
              ...prev,
              status: "done",
              result,
              elapsedMs: Date.now() - startedAt.current,
              retrievedContext: result.retrieved_context,
              patchDescriptions: orderedPatches(patchMap.current),
              populated: new Set<ReportSection>([
                ...prev.populated,
                "visual",
                "priors",
                "headline",
                "interpretation",
                "trace",
              ]),
            }));
          } else if (event.type === "error") {
            setState((prev) => ({
              ...prev,
              status: "error",
              error: event.data.details ?? event.data.error,
            }));
          }
        },
        controller.signal,
      );
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setState((prev) => ({ ...prev, status: "error", error: (err as Error).message }));
    }
  }, []);

  return { ...state, submit, reset };
}

function orderedPatches(map: Map<number, string>): string[] {
  return [...map.entries()].sort((a, b) => a[0] - b[0]).map(([, text]) => text);
}

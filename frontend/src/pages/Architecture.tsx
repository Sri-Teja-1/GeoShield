import { useMemo } from "react";
import { type Edge, MarkerType, type Node } from "@xyflow/react";
import { AgentGraph } from "../components/architecture/AgentGraph";
import { type AgentNodeData, type NodeKind } from "../components/architecture/NodeHoverCard";
import { Eyebrow } from "../components/ui/Eyebrow";

interface RawNode extends AgentNodeData {
  x: number;
  y: number;
}

// Node data sourced from ARCHITECTURE.md §4.3. Positions are hand-tuned (the
// mockup's layout) rather than dagre auto-layout for fidelity (§9.4 permits manual tuning).
const RAW_NODES: RawNode[] = [
  {
    id: "validate", label: "validate", x: 470, y: 30, kind: "linear", icon: "check",
    fn: "Validates inputs (image, coords, class list) and computes deterministic hashes (image_hash, class_list_hash). Generates the analysis_id UUID.",
    inputs: ["image_bytes", "lat, lon", "class_list"],
    outputs: ["class_list_hash", "image_hash", "analysis_id"],
    failure: "Fatal — request returns HTTP 400.",
  },
  {
    id: "preprocess", label: "preprocess", x: 470, y: 140, kind: "linear", icon: "layers",
    fn: "EXIF orientation correction, RGB conversion, dimension validation, and the tiling decision (≤1024px passthrough; >1024px tiles at 512×512 with 10% overlap; long edges above 1536px are downscaled first to bound vLLM cost).",
    inputs: ["image_bytes"],
    outputs: ["processed_patches", "was_tiled", "num_patches"],
    failure: "Fatal if the image is below the 224px minimum dimension.",
  },
  {
    id: "decide_cluster", label: "decide_cluster", x: 470, y: 250, kind: "decision", icon: "branch",
    fn: "Selects a clustering strategy by class-list length: none (2–9), hierarchical_d1 (10–25), or hierarchical_d2 (26+).",
    inputs: ["class_list"],
    outputs: ["clustering_strategy", "effective_class_list"],
    branches: ["classes < 10 → describe_patches", "classes ≥ 10 → cluster"],
    failure: "No failure — pure routing.",
  },
  {
    id: "cluster", label: "cluster", x: 200, y: 360, kind: "conditional", icon: "git",
    fn: "Generates a meta-class hierarchy via the LLM, cached by class_list_hash to avoid recomputing for the same taxonomy.",
    inputs: ["class_list", "class_list_hash"],
    outputs: ["class_hierarchy", "effective_class_list", "used_clustering = true"],
    failure: "Falls back to no clustering with the original class list.",
  },
  {
    id: "describe_patches", label: "describe_patches", x: 470, y: 470, kind: "parallel", icon: "cpu",
    fn: "Fans out parallel vLLM calls (one per patch via LangGraph Send) to generate per-patch descriptions. Concurrency capped at 4.",
    inputs: ["processed_patches"],
    outputs: ["patch_descriptions[]"],
    failure: "Per-patch failures append an empty string; the pipeline continues.",
  },
  {
    id: "synthesize", label: "synthesize", x: 470, y: 580, kind: "linear", icon: "cpu",
    fn: "LLM call combining per-patch descriptions into one coherent description. Skipped (passthrough) for single-patch images.",
    inputs: ["patch_descriptions", "was_tiled"],
    outputs: ["synthesized_description"],
    failure: "Falls back to spatially-labeled concatenation.",
  },
  {
    id: "retrieve", label: "retrieve", x: 470, y: 690, kind: "linear", icon: "database",
    fn: "Hybrid Qdrant query: geo_radius + class_list_hash + optional time + confidence floor (priors of the exact same image are excluded), ranked by cosine similarity to the description embedding. Top-3 returned.",
    inputs: ["lat, lon", "class_list_hash", "synthesized_description", "retrieval_radius_km"],
    outputs: ["retrieved_context", "retrieval_relaxation_applied"],
    failure: "Returns empty context; the pipeline proceeds.",
  },
  {
    id: "classify", label: "classify", x: 470, y: 800, kind: "decision", icon: "target",
    fn: "Structured-output LLM call (Gemini Flash, JSON mode) returning class, confidence (1–5), reasoning, alternatives, and ambiguity reason. When clustering ran, a second refinement call maps the winning meta-class to one of the user's original classes. On the retry pass, commits the higher-confidence of the two attempts.",
    inputs: ["synthesized_description", "effective_class_list", "class_hierarchy", "retrieved_context"],
    outputs: ["predicted_class", "predicted_meta_class", "confidence", "reasoning", "alternative_classes"],
    branches: ["conf ≥ 4 → store", "conf 2–3 → retry", "conf ≤ 1 → clip_fallback"],
    failure: "Sets confidence = 0; the gate routes to CLIP fallback.",
  },
  {
    id: "retry_vllm_targeted", label: "retry_vllm_targeted", x: 180, y: 910, kind: "conditional", icon: "refresh",
    fn: "Snapshots the first attempt, then re-runs the vLLM with a targeted disambiguation prompt focused on distinguishing the top candidate classes, and re-enters classify — which keeps whichever attempt scored higher.",
    inputs: ["predicted_class", "alternative_classes", "ambiguity_reason"],
    outputs: ["first_attempt", "updated patch_descriptions", "updated synthesized_description", "used_retry = true"],
    failure: "Falls through to the CLIP fallback.",
  },
  {
    id: "clip_fallback", label: "clip_fallback", x: 760, y: 910, kind: "conditional", icon: "flame",
    fn: "Local CLIP image-to-text similarity classification — the last resort when the LLM path bottoms out. Scores the user's original class labels directly (CLIP has no prompt-dilution problem with large lists).",
    inputs: ["image_bytes", "class_list"],
    outputs: ["predicted_class", "confidence = 2", "used_clip_fallback = true"],
    failure: "Returns the argmax class with confidence 0; logged.",
  },
  {
    id: "store", label: "store", x: 470, y: 1020, kind: "linear", icon: "database",
    fn: "Persists the analysis to Qdrant if confidence ≥ 3 — idempotently: a prior point for the same image + taxonomy is replaced, not duplicated. The image preview always goes to object storage. Storage failures are non-fatal.",
    inputs: ["all accumulated state"],
    outputs: ["Qdrant point written", "image_ref in object storage"],
    failure: "Logs the error but always succeeds at the response level.",
  },
  {
    id: "format", label: "format", x: 470, y: 1130, kind: "linear", icon: "check",
    fn: "Builds the AnalyzeResponse from accumulated state, distinguishing user-facing fields from internal debug data.",
    inputs: ["all accumulated state"],
    outputs: ["final_result (AnalyzeResponse)"],
    failure: "No external calls — pure assembly logic.",
  },
];

type EdgeKind = "linear" | "conditional" | "parallel" | "retry";

interface RawEdge {
  from: string;
  to: string;
  kind: EdgeKind;
  label?: string;
}

const RAW_EDGES: RawEdge[] = [
  { from: "validate", to: "preprocess", kind: "linear" },
  { from: "preprocess", to: "decide_cluster", kind: "linear" },
  { from: "decide_cluster", to: "cluster", kind: "conditional", label: "classes ≥ 10" },
  { from: "decide_cluster", to: "describe_patches", kind: "conditional", label: "classes < 10" },
  { from: "cluster", to: "describe_patches", kind: "linear" },
  { from: "describe_patches", to: "synthesize", kind: "parallel" },
  { from: "synthesize", to: "retrieve", kind: "linear" },
  { from: "retrieve", to: "classify", kind: "linear" },
  { from: "classify", to: "retry_vllm_targeted", kind: "conditional", label: "conf 2–3" },
  { from: "classify", to: "clip_fallback", kind: "conditional", label: "conf ≤ 1" },
  { from: "classify", to: "store", kind: "conditional", label: "conf ≥ 4" },
  { from: "retry_vllm_targeted", to: "classify", kind: "retry", label: "one retry" },
  { from: "clip_fallback", to: "store", kind: "linear" },
  { from: "store", to: "format", kind: "linear" },
];

const EDGE_COLOR: Record<EdgeKind, string> = {
  linear: "var(--on-surface-variant)",
  conditional: "var(--warning)",
  parallel: "var(--tertiary)",
  retry: "var(--danger)",
};

const LEGEND: { kind: EdgeKind; label: string }[] = [
  { kind: "linear", label: "linear edge" },
  { kind: "conditional", label: "conditional edge" },
  { kind: "retry", label: "retry / loop" },
  { kind: "parallel", label: "parallel fan-out" },
];

const KIND_DOT: Record<NodeKind, string> = {
  linear: "var(--on-surface-variant)",
  decision: "var(--primary)",
  conditional: "var(--warning)",
  parallel: "var(--tertiary)",
};

export default function Architecture() {
  const nodes = useMemo<Node[]>(
    () =>
      RAW_NODES.map(({ x, y, ...data }) => ({
        id: data.id,
        type: "agent",
        position: { x, y },
        data,
      })),
    [],
  );

  const edges = useMemo<Edge[]>(
    () =>
      RAW_EDGES.map((e) => {
        const color = EDGE_COLOR[e.kind];
        const dashed = e.kind === "conditional" ? "4 4" : e.kind === "retry" ? "2 6" : undefined;
        return {
          id: `${e.from}-${e.to}`,
          source: e.from,
          target: e.to,
          type: "default",
          animated: e.kind === "retry" || e.kind === "parallel",
          label: e.label,
          style: { stroke: color, strokeWidth: 1.5, strokeDasharray: dashed, opacity: e.kind === "linear" ? 0.5 : 0.85 },
          markerEnd: { type: MarkerType.ArrowClosed, color, width: 16, height: 16 },
          labelStyle: { fill: color, fontFamily: "var(--font-mono)", fontSize: 10 },
          labelBgStyle: { fill: "var(--surface-container-lowest)", fillOpacity: 0.9 },
          labelBgPadding: [4, 2] as [number, number],
          labelBgBorderRadius: 3,
        };
      }),
    [],
  );

  return (
    <div className="relative h-[calc(100vh-4rem)] w-full overflow-hidden bg-surface-container-lowest">
      {/* Header overlay — top-left */}
      <div
        className="absolute left-2xl top-xl z-[10] max-w-md rounded-md border border-outline-variant/15 p-lg"
        style={{ background: "var(--glass-bg)", backdropFilter: "blur(var(--glass-blur))", boxShadow: "var(--shadow-card)" }}
      >
        <Eyebrow>§ Architecture · LangGraph Agent</Eyebrow>
        <h1 className="mt-sm font-display text-headline-lg text-on-surface">Agent Graph</h1>
        <p className="mt-1 font-body text-body-sm leading-relaxed text-on-surface-variant">
          The classification pipeline as executed by the LangGraph agent — compiled once at startup. Hover a node for
          its IO contract. Conditional edges are dashed; the retry edge loops back.
        </p>
        <div className="mt-md flex gap-md font-mono text-label-sm text-on-surface-variant tabular-nums">
          <span>{RAW_NODES.length} nodes</span>
          <span>·</span>
          <span>{RAW_EDGES.length} edges</span>
          <span>·</span>
          <span>1 retry loop</span>
        </div>
      </div>

      {/* Legend — top-right */}
      <div
        className="absolute right-2xl top-xl z-[10] w-52 rounded-md border border-outline-variant/15 p-lg"
        style={{ background: "var(--glass-bg)", backdropFilter: "blur(var(--glass-blur))", boxShadow: "var(--shadow-card)" }}
      >
        <Eyebrow>Legend</Eyebrow>
        <div className="mt-md space-y-2">
          {LEGEND.map((l) => (
            <div key={l.kind} className="flex items-center gap-md font-mono text-label-md text-on-surface-variant">
              <svg width="32" height="2" className="flex-shrink-0">
                <line
                  x1="0"
                  y1="1"
                  x2="32"
                  y2="1"
                  stroke={EDGE_COLOR[l.kind]}
                  strokeWidth="1.5"
                  strokeDasharray={l.kind === "conditional" ? "4 4" : l.kind === "retry" ? "2 6" : undefined}
                />
              </svg>
              {l.label}
            </div>
          ))}
          <div className="mt-2 border-t border-outline-variant/15 pt-2">
            {(["decision", "conditional", "parallel"] as NodeKind[]).map((k) => (
              <div key={k} className="flex items-center gap-md font-mono text-label-md text-on-surface-variant">
                <span className="h-2 w-2 flex-shrink-0 rounded-full" style={{ background: KIND_DOT[k] }} />
                {k} node
              </div>
            ))}
          </div>
        </div>
      </div>

      <AgentGraph nodes={nodes} edges={edges} />
    </div>
  );
}

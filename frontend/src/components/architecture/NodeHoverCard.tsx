import { autoUpdate, flip, FloatingPortal, offset, shift, useFloating } from "@floating-ui/react";
import { useEffect } from "react";

export type NodeKind = "linear" | "decision" | "conditional" | "parallel";

export interface AgentNodeData {
  id: string;
  label: string;
  kind: NodeKind;
  icon: string;
  fn: string;
  inputs: string[];
  outputs: string[];
  branches?: string[];
  failure: string;
  [key: string]: unknown; // satisfies React Flow's Record node-data constraint
}

const ACCENT: Record<NodeKind, string> = {
  linear: "var(--on-surface-variant)",
  decision: "var(--primary)",
  conditional: "var(--warning)",
  parallel: "var(--tertiary)",
};

function Section({ label, items, color }: { label: string; items: string[]; color?: string }) {
  return (
    <div className="mb-md">
      <div className="mb-1 font-mono text-label-sm uppercase tracking-[0.1em] text-on-surface-variant/70">{label}</div>
      {items.map((it) => (
        <div key={it} className="font-mono text-label-md" style={{ color: color ?? "var(--on-surface)" }}>
          · {it}
        </div>
      ))}
    </div>
  );
}

/** Glass hover card for an agent node (§8), placed by floating-ui (right, flip left). */
export function NodeHoverCard({ node, reference }: { node: AgentNodeData; reference: HTMLElement | null }) {
  const { refs, floatingStyles } = useFloating({
    placement: "right-start",
    middleware: [offset(16), flip({ fallbackPlacements: ["left-start"] }), shift({ padding: 12 })],
    whileElementsMounted: autoUpdate,
  });

  useEffect(() => {
    refs.setReference(reference);
  }, [reference, refs]);

  if (!reference) return null;

  return (
    <FloatingPortal>
      <div
        ref={refs.setFloating}
        style={{
          ...floatingStyles,
          width: 320,
          background: "rgba(26, 31, 42, 0.96)",
          backdropFilter: "blur(12px)",
          boxShadow: "var(--shadow-modal)",
          zIndex: 1000,
        }}
        className="fade-up pointer-events-none rounded-md border border-outline-variant/40 p-lg"
      >
        <div className="mb-sm font-mono text-headline-sm font-semibold" style={{ color: ACCENT[node.kind] }}>
          {node.label}
        </div>
        <p className="mb-md font-body text-label-md leading-relaxed text-on-surface-variant">{node.fn}</p>
        <div className="mb-md h-px bg-outline-variant/20" />
        <Section label="Inputs" items={node.inputs} />
        <Section label="Outputs" items={node.outputs} />
        {node.branches && <Section label="Branches" items={node.branches} color="var(--warning)" />}
        <div>
          <div className="mb-1 font-mono text-label-sm uppercase tracking-[0.1em] text-on-surface-variant/70">Failure</div>
          <div className="font-body text-label-md leading-relaxed text-on-surface-variant">{node.failure}</div>
        </div>
      </div>
    </FloatingPortal>
  );
}

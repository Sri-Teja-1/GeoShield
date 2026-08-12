import {
  Background,
  BackgroundVariant,
  Controls,
  type Edge,
  Handle,
  MiniMap,
  type Node,
  type NodeProps,
  Position,
  ReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useMemo, useRef, useState } from "react";
import {
  Check,
  Cpu,
  Database,
  Flame,
  GitBranch,
  GitMerge,
  Layers,
  RotateCcw,
  Split,
  Target,
} from "lucide-react";
import { NodeHoverCard, type AgentNodeData, type NodeKind } from "./NodeHoverCard";

const ICONS: Record<string, typeof Check> = {
  check: Check,
  layers: Layers,
  branch: Split,
  git: GitMerge,
  cpu: Cpu,
  database: Database,
  target: Target,
  refresh: RotateCcw,
  flame: Flame,
  gitbranch: GitBranch,
};

const KIND_STYLE: Record<NodeKind, { bg: string; border: string; accent: string }> = {
  linear: { bg: "var(--surface-container)", border: "rgba(42,49,64,0.6)", accent: "var(--on-surface-variant)" },
  decision: { bg: "rgba(173,198,255,0.10)", border: "rgba(173,198,255,0.4)", accent: "var(--primary)" },
  conditional: { bg: "rgba(255,199,107,0.08)", border: "rgba(255,199,107,0.35)", accent: "var(--warning)" },
  parallel: { bg: "rgba(78,222,163,0.08)", border: "rgba(78,222,163,0.35)", accent: "var(--tertiary)" },
};

/** Custom React Flow node — the agent node box. */
function AgentNode({ data }: NodeProps) {
  const node = data as AgentNodeData;
  const style = KIND_STYLE[node.kind];
  const Icon = ICONS[node.icon] ?? Check;
  return (
    <div
      className="agent-node fade-up flex h-[60px] w-[160px] items-center gap-md rounded-md px-lg"
      style={{
        background: style.bg,
        border: `1px solid ${style.border}`,
        ["--node-accent" as string]: style.accent,
      }}
    >
      <Handle type="target" position={Position.Top} className="!h-1.5 !w-1.5 !border-0 !bg-on-surface-variant/40" />
      <Icon size={15} style={{ color: style.accent }} />
      <span className="font-mono text-label-md font-medium tracking-[0.02em] text-on-surface">{node.label}</span>
      <Handle type="source" position={Position.Bottom} className="!h-1.5 !w-1.5 !border-0 !bg-on-surface-variant/40" />
    </div>
  );
}

export function AgentGraph({ nodes, edges }: { nodes: Node[]; edges: Edge[] }) {
  const nodeTypes = useMemo(() => ({ agent: AgentNode }), []);
  const [hovered, setHovered] = useState<{ data: AgentNodeData; el: HTMLElement } | null>(null);
  const timer = useRef<number>();

  const onEnter = (event: React.MouseEvent, node: Node) => {
    window.clearTimeout(timer.current);
    const el = event.currentTarget as HTMLElement;
    timer.current = window.setTimeout(() => setHovered({ data: node.data as AgentNodeData, el }), 200);
  };
  const onLeave = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setHovered(null), 100);
  };

  return (
    <div className="h-full w-full">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        minZoom={0.3}
        maxZoom={1.6}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        proOptions={{ hideAttribution: true }}
        onNodeMouseEnter={onEnter}
        onNodeMouseLeave={onLeave}
      >
        <Background variant={BackgroundVariant.Dots} gap={28} size={1} color="rgba(168,177,196,0.10)" />
        <Controls showInteractive={false} position="bottom-left" />
        <MiniMap
          position="bottom-right"
          pannable
          zoomable
          maskColor="rgba(11,14,20,0.7)"
          style={{ background: "var(--surface-container)", border: "1px solid rgba(42,49,64,0.6)", borderRadius: 6 }}
          nodeColor={(n) => KIND_STYLE[(n.data as AgentNodeData).kind]?.accent ?? "var(--on-surface-variant)"}
        />
      </ReactFlow>
      {hovered && <NodeHoverCard node={hovered.data} reference={hovered.el} />}
    </div>
  );
}

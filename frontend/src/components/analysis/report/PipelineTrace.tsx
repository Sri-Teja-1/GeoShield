import { GitBranch } from "lucide-react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "../../ui/accordion";
import type { AnalyzeResponse } from "../../../types/api";

/** Section 5 — Pipeline Trace (§10), collapsed by default. The demo surface. */
export function PipelineTrace({
  result,
  elapsedMs,
  numPatches,
  models,
}: {
  result: AnalyzeResponse;
  elapsedMs: number | null;
  numPatches: number;
  models?: { vllm?: string | null; llm?: string | null; embedding?: string | null };
}) {
  const rows: [string, string][] = [
    ["used_clustering", String(result.used_clustering)],
    ...(result.predicted_meta_class
      ? ([["meta_class", result.predicted_meta_class]] as [string, string][])
      : []),
    ["used_retry", String(result.used_retry)],
    ["used_clip_fallback", String(result.used_clip_fallback)],
    ["was_tiled", `${numPatches > 1} (${numPatches} ${numPatches === 1 ? "patch" : "patches"})`],
  ];
  if (models?.vllm) rows.push(["vllm_model", models.vllm]);
  if (models?.llm) rows.push(["llm_model", models.llm]);
  if (models?.embedding) rows.push(["embedding_model", models.embedding]);
  if (elapsedMs != null) rows.push(["total_latency", `${(elapsedMs / 1000).toFixed(2)}s`]);

  return (
    <div className="fade-up rounded-md bg-surface-container-low px-xl">
      <Accordion type="single" collapsible>
        <AccordionItem value="trace">
          <AccordionTrigger>
            <span className="flex items-center gap-sm">
              <GitBranch size={14} className="text-primary" />
              <span className="font-mono text-label-md font-medium uppercase tracking-[0.12em]">Pipeline Trace</span>
            </span>
          </AccordionTrigger>
          <AccordionContent>
            <table className="w-full border-t border-outline-variant/15 pt-md font-mono text-label-md tabular-nums">
              <tbody>
                {rows.map(([k, v]) => (
                  <tr key={k}>
                    <td className="w-48 py-1 text-on-surface-variant">{k}</td>
                    <td className="py-1 text-on-surface">{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </div>
  );
}

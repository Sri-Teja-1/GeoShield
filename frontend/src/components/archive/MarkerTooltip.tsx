import { confidenceColorVar, confidenceLabel, formatDate } from "../../lib/utils";
import type { RetrievedContext } from "../../types/api";

/** Glass tooltip content shown on marker hover (§9.3). */
export function MarkerTooltip({ record }: { record: RetrievedContext }) {
  const color = confidenceColorVar(record.confidence);
  return (
    <div className="min-w-[180px]">
      <div className="font-display text-headline-sm text-on-surface">{record.predicted_class}</div>
      <div className="mt-1 flex items-center gap-md font-mono text-label-sm tabular-nums">
        <span style={{ color }}>{confidenceLabel(record.confidence)}</span>
        <span className="text-on-surface-variant">{formatDate(record.timestamp)}</span>
      </div>
      <div className="mt-1.5 font-body text-label-sm text-on-surface-variant/70">Click to view full report</div>
    </div>
  );
}

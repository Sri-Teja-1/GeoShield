import { Database, Layers } from "lucide-react";
import { confidenceColorVar, formatDate } from "../../../lib/utils";
import type { RetrievedContext } from "../../../types/api";

/** Section 4 — Prior Context (§10): retrieved prior-analysis cards. */
export function PriorContext({
  retrieved,
  radiusKm,
  timeWindowLabel,
  relaxation,
}: {
  retrieved: RetrievedContext[];
  radiusKm: number;
  timeWindowLabel: string;
  relaxation: string[];
}) {
  return (
    <div className="fade-up rounded-md bg-surface-container-low">
      <div className="flex flex-wrap items-center gap-sm border-b border-outline-variant/15 px-xl py-lg">
        <Database size={14} className="text-primary" />
        <span className="font-mono text-label-md font-medium uppercase tracking-[0.12em] text-on-surface-variant">
          Prior Context · {retrieved.length} retrieved
        </span>
        {retrieved.length > 0 && (
          <span className="ml-auto font-mono text-label-sm text-on-surface-variant tabular-nums">
            within {radiusKm} km · {timeWindowLabel}
          </span>
        )}
      </div>

      <div className="p-lg">
        {relaxation.length > 0 && (
          <div className="mb-md rounded-sm border border-warning/20 bg-warning/5 px-md py-2 font-body text-label-md text-warning">
            Search relaxed: {relaxation.join("; ")}.
          </div>
        )}

        {retrieved.length === 0 ? (
          <div className="py-lg text-center font-body text-body-sm text-on-surface-variant">
            No prior analyses within selected range for this class taxonomy.
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-md">
            {retrieved.map((ctx) => (
              <div key={ctx.analysis_id} className="rounded-sm border border-outline-variant/15 bg-on-surface/[0.025] p-md">
                <div className="mb-sm flex items-center justify-between font-mono text-label-sm tabular-nums">
                  <span className="text-on-surface-variant">{formatDate(ctx.timestamp)}</span>
                  {ctx.distance_km != null && (
                    <span className="text-on-surface-variant">{ctx.distance_km.toFixed(2)} km</span>
                  )}
                </div>
                <div className="mb-sm flex items-center gap-1.5">
                  <Layers size={11} className="text-on-surface-variant" />
                  <span className="font-mono text-label-md font-medium uppercase tracking-[0.04em] text-on-surface">
                    {ctx.predicted_class}
                  </span>
                  <span
                    className="ml-auto font-mono text-label-sm tabular-nums"
                    style={{ color: confidenceColorVar(ctx.confidence) }}
                  >
                    c{ctx.confidence}
                  </span>
                </div>
                <p className="line-clamp-4 font-body text-label-md leading-relaxed text-on-surface-variant">
                  {ctx.description_snippet}
                </p>
                <div className="mt-sm font-body text-[10px] text-on-surface-variant/70">
                  Model-generated reasoning from prior analysis
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

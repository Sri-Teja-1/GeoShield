import { ArrowRight, Database } from "lucide-react";
import { ConfidenceIndicator } from "../ui/ConfidenceIndicator";
import { confidenceColorVar, formatDate, cn } from "../../lib/utils";
import type { RetrievedContext } from "../../types/api";

export function AnalysisCard({
  record,
  active,
  onSelect,
  onLocate,
  onOpen,
}: {
  record: RetrievedContext;
  active: boolean;
  onSelect: () => void;
  onLocate: () => void;
  onOpen: () => void;
}) {
  const color = confidenceColorVar(record.confidence);
  return (
    <div
      onClick={onSelect}
      className={cn(
        "relative cursor-pointer rounded-md border p-md transition-all duration-150",
        active ? "border-primary/30 bg-primary/[0.06]" : "border-transparent hover:bg-surface-container",
      )}
    >
      {active && <span className="absolute inset-y-3 -left-3 w-0.5 rounded-full bg-primary" />}

      <div className="mb-1.5 flex items-center justify-between">
        <div className="flex items-center gap-sm">
          <span className="h-2 w-2 rounded-full" style={{ background: color, boxShadow: `0 0 6px ${color}` }} />
          <span className="font-mono text-label-md font-medium uppercase tracking-[0.04em] text-on-surface">
            {record.predicted_class}
          </span>
          {(record.prior_count ?? 0) > 0 && (
            <span className="inline-flex items-center gap-1 rounded-sm bg-primary/10 px-1.5 py-0.5 font-mono text-label-sm text-primary">
              <Database size={9} />
              {record.prior_count} {record.prior_count === 1 ? "prior" : "priors"}
            </span>
          )}
        </div>
        <ConfidenceIndicator score={record.confidence} size={6} showLabel={false} />
      </div>

      <p className="mb-2 line-clamp-2 font-body text-label-md leading-relaxed text-on-surface-variant">
        {record.description_snippet}
      </p>

      <div className="flex items-center justify-between font-mono text-label-sm text-on-surface-variant tabular-nums">
        <span>
          {formatDate(record.timestamp)} · {record.lat.toFixed(3)}°, {record.lon.toFixed(3)}°
        </span>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onLocate();
          }}
          className="inline-flex items-center gap-1 text-primary hover:text-primary/80"
        >
          Locate <ArrowRight size={10} />
        </button>
      </div>

      {active && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
          className="mt-2.5 inline-flex items-center gap-1.5 rounded-sm border border-primary/30 bg-primary/10 px-md py-1.5 text-label-md font-medium text-primary"
        >
          Full report <ArrowRight size={10} />
        </button>
      )}
    </div>
  );
}

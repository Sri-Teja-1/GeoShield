import { ConfidenceIndicator } from "../../ui/ConfidenceIndicator";
import { Eyebrow } from "../../ui/Eyebrow";
import { confidenceGlow, formatTimestamp } from "../../../lib/utils";
import type { AnalyzeResponse } from "../../../types/api";

/** Section 1 — Headline Result (§10). Semantic glow keyed to confidence. */
export function HeadlineResult({
  result,
  imageUrl,
  coords,
  timestamp,
}: {
  result: AnalyzeResponse;
  imageUrl: string | null;
  coords: { lat: number; lon: number } | null;
  timestamp: string | null;
}) {
  return (
    <div
      className="fade-up flex gap-xl rounded-md bg-surface-container-low p-xl"
      style={{ boxShadow: confidenceGlow(result.confidence) }}
    >
      {imageUrl && (
        <img
          src={imageUrl}
          alt="Analyzed satellite scene"
          className="h-28 w-40 flex-shrink-0 rounded-sm border border-outline-variant/15 object-cover"
        />
      )}
      <div className="min-w-0 flex-1">
        <div className="mb-sm flex flex-wrap items-center gap-md">
          <Eyebrow className="text-tertiary">● Classified</Eyebrow>
          <ConfidenceIndicator score={result.confidence} />
        </div>
        <div className="mb-md break-words font-display text-display-sm leading-none text-on-surface">
          {result.predicted_class}
        </div>
        <div className="flex flex-wrap gap-x-lg gap-y-1 font-mono text-label-md text-on-surface-variant tabular-nums">
          <span>
            analysis_id <span className="text-on-surface">{result.analysis_id.slice(0, 8)}</span>
          </span>
          <span>
            retrieved <span className="text-on-surface">{result.retrieved_context.length} priors</span>
          </span>
          {coords && (
            <span className="text-on-surface">
              {coords.lat.toFixed(4)}°, {coords.lon.toFixed(4)}°
            </span>
          )}
          {timestamp && <span>{formatTimestamp(timestamp)}</span>}
        </div>
        <div className="mt-md font-body text-label-sm text-on-surface-variant">Model-generated classification</div>
      </div>
    </div>
  );
}

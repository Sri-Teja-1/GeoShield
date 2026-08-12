import { confidenceColorVar, confidenceLabel } from "../../lib/utils";

/** Five dots + paired text label (§8). Confidence is never color-only. */
export function ConfidenceIndicator({
  score,
  size = 8,
  showLabel = true,
  max = 5,
}: {
  score: number;
  size?: number;
  showLabel?: boolean;
  max?: number;
}) {
  const color = confidenceColorVar(score);
  return (
    <span className="inline-flex items-center gap-md">
      <span className="inline-flex items-center gap-xs">
        {Array.from({ length: max }).map((_, i) => {
          const filled = i < score;
          return (
            <span
              key={i}
              className="rounded-full"
              style={{
                width: size,
                height: size,
                background: filled ? color : "rgba(168,177,196,0.2)",
                boxShadow: filled ? `0 0 6px ${color}` : "none",
              }}
            />
          );
        })}
      </span>
      {showLabel && (
        <span className="font-body text-label-md font-medium" style={{ color }}>
          Confidence: {confidenceLabel(score)}
        </span>
      )}
    </span>
  );
}

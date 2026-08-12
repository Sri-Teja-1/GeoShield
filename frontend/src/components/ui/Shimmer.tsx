import { cn } from "../../lib/utils";

/** Left-to-right sweep shimmer (§7) — the unified loading language. */
export function Shimmer({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return <div className={cn("shimmer", className)} style={style} />;
}

import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

/** Small-caps technical label (§4). Used for "§ SECTION" style headers. */
export function Eyebrow({
  children,
  className,
  style,
}: {
  children: ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <div
      className={cn(
        "font-mono text-label-sm font-medium uppercase tracking-[0.14em] text-primary tabular-nums",
        className,
      )}
      style={style}
    >
      {children}
    </div>
  );
}

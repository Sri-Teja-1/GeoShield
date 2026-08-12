import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

/** Floating glass surface (§8): surface_variant @ 60% + 32px blur + ghost border. */
export function GlassCard({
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
      className={cn("rounded-md border border-outline-variant/15 p-lg", className)}
      style={{
        background: "var(--glass-bg)",
        backdropFilter: "blur(var(--glass-blur))",
        WebkitBackdropFilter: "blur(var(--glass-blur))",
        boxShadow: "var(--shadow-card)",
        ...style,
      }}
    >
      {children}
    </div>
  );
}

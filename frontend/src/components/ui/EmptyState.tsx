import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

/** Centered empty state (§8): icon, headline, subtext, optional action. */
export function EmptyState({
  icon,
  title,
  subtext,
  action,
  className,
}: {
  icon: ReactNode;
  title: string;
  subtext?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center text-center", className)}>
      <div className="mb-lg text-on-surface-variant">{icon}</div>
      <h3 className="font-display text-headline-sm text-on-surface">{title}</h3>
      {subtext && <p className="mt-sm max-w-sm font-body text-body-sm text-on-surface-variant">{subtext}</p>}
      {action && <div className="mt-lg">{action}</div>}
    </div>
  );
}

import { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import { Shield } from "lucide-react";
import { getHealth } from "../../lib/api";
import { cn } from "../../lib/utils";

const LINKS = [
  { to: "/", label: "Overview", end: true },
  { to: "/analysis", label: "Analysis", end: false },
  { to: "/archive", label: "Archive", end: false },
  { to: "/architecture", label: "Architecture", end: false },
];

function HealthIndicator() {
  const [status, setStatus] = useState<"ok" | "degraded" | "offline">("offline");

  useEffect(() => {
    let alive = true;
    getHealth()
      .then((h) => alive && setStatus(h.status === "ok" ? "ok" : "degraded"))
      .catch(() => alive && setStatus("offline"));
    return () => {
      alive = false;
    };
  }, []);

  const color =
    status === "ok" ? "var(--success)" : status === "degraded" ? "var(--warning)" : "var(--danger)";
  const label = status === "offline" ? "API · OFFLINE" : `QDRANT · ${status === "ok" ? "OK" : "DEGRADED"}`;

  return (
    <div className="ml-auto inline-flex items-center gap-sm font-mono text-label-sm tracking-[0.08em] text-on-surface-variant tabular-nums">
      <span
        className="soft-pulse h-1.5 w-1.5 rounded-full"
        style={{ background: color, boxShadow: `0 0 6px ${color}` }}
      />
      {label}
    </div>
  );
}

export default function Nav() {
  return (
    <header className="sticky top-0 z-[100] flex h-16 flex-shrink-0 items-center border-b border-outline-variant/40 bg-surface-container-lowest/85 px-2xl backdrop-blur-xl">
      <NavLink to="/" className="mr-10 flex items-center gap-md">
        <span
          className="grid h-7 w-7 place-items-center rounded-md"
          style={{
            background: "linear-gradient(135deg, var(--primary), var(--primary-container))",
            boxShadow: "0 0 12px rgba(173,198,255,0.35)",
          }}
        >
          <Shield size={15} className="text-on-primary" strokeWidth={2} />
        </span>
        <span className="font-display text-headline-sm font-bold uppercase tracking-[0.06em] text-on-surface">
          Geo<span className="text-primary">Shield</span>
        </span>
      </NavLink>

      <nav className="flex gap-xs">
        {LINKS.map((link) => (
          <NavLink
            key={link.to}
            to={link.to}
            end={link.end}
            className={({ isActive }) =>
              cn(
                "relative px-lg py-sm text-body-sm font-medium transition-colors duration-150",
                isActive ? "text-primary" : "text-on-surface-variant hover:text-on-surface",
              )
            }
          >
            {({ isActive }) => (
              <>
                {link.label}
                {isActive && (
                  <span className="absolute inset-x-lg -bottom-[22px] h-0.5 rounded-full bg-primary" />
                )}
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <HealthIndicator />
    </header>
  );
}

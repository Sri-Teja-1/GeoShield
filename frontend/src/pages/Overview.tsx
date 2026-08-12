import { useNavigate } from "react-router-dom";
import { GitBranch, Play } from "lucide-react";
import { Button } from "../components/ui/Button";

/** Decorative orbital radar (ported from the mockup, retoned to DESIGN tokens). */
function Radar() {
  return (
    <div className="relative hidden flex-shrink-0 lg:block" style={{ width: 480, height: 480 }}>
      <svg viewBox="0 0 480 480" className="absolute inset-0" width="480" height="480">
        {[60, 120, 180, 220].map((r) => (
          <circle key={r} cx="240" cy="240" r={r} fill="none" stroke="rgba(173,198,255,0.12)" strokeWidth="1" />
        ))}
        <line x1="20" y1="240" x2="460" y2="240" stroke="rgba(173,198,255,0.15)" strokeWidth="1" />
        <line x1="240" y1="20" x2="240" y2="460" stroke="rgba(173,198,255,0.15)" strokeWidth="1" />
        <line x1="86" y1="86" x2="394" y2="394" stroke="rgba(173,198,255,0.08)" strokeWidth="1" strokeDasharray="2 4" />
        <line x1="394" y1="86" x2="86" y2="394" stroke="rgba(173,198,255,0.08)" strokeWidth="1" strokeDasharray="2 4" />

        {/* Land masses */}
        <path
          d="M 180 200 Q 200 180, 230 190 Q 260 195, 270 220 Q 265 245, 240 250 Q 210 245, 195 230 Z"
          fill="rgba(78,222,163,0.18)"
          stroke="rgba(78,222,163,0.4)"
          strokeWidth="1"
        />
        <path d="M 285 210 Q 305 215, 310 235 Q 305 250, 290 245 Z" fill="rgba(78,222,163,0.18)" stroke="rgba(78,222,163,0.4)" strokeWidth="1" />
        <path d="M 195 270 Q 215 275, 220 290 Q 210 300, 195 295 Z" fill="rgba(78,222,163,0.18)" stroke="rgba(78,222,163,0.4)" strokeWidth="1" />

        {/* Center reticle */}
        <circle cx="240" cy="240" r="6" fill="var(--primary)" />
        <circle cx="240" cy="240" r="14" fill="none" stroke="var(--primary)" strokeWidth="1.5" />

        {/* Markers */}
        <circle cx="295" cy="225" r="4" fill="var(--primary)" />
        <circle cx="200" cy="285" r="4" fill="var(--warning)" />
        <circle cx="220" cy="195" r="4" fill="var(--tertiary)" />
        <circle cx="280" cy="280" r="4" fill="var(--danger)" />

        {/* Sweep beam */}
        <g style={{ transformOrigin: "240px 240px", animation: "radar-sweep 6s linear infinite" }}>
          <defs>
            <linearGradient id="sweep" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.5" />
              <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d="M 240 240 L 240 20 A 220 220 0 0 1 350 60 Z" fill="url(#sweep)" />
        </g>

        {/* Coordinate labels */}
        <text x="450" y="244" textAnchor="end" fontFamily="var(--font-mono)" fontSize="10" fill="var(--on-surface-variant)" letterSpacing="0.08em">
          E 78°29'13"
        </text>
        <text x="240" y="14" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="10" fill="var(--on-surface-variant)" letterSpacing="0.08em">
          N 17°23'06"
        </text>
        <text x="20" y="476" fontFamily="var(--font-mono)" fontSize="10" fill="var(--on-surface-variant)" letterSpacing="0.08em">
          ALT 8.4km
        </text>
        <text x="460" y="476" textAnchor="end" fontFamily="var(--font-mono)" fontSize="10" fill="var(--tertiary)" letterSpacing="0.08em">
          SAT-LOCK
        </text>
      </svg>
    </div>
  );
}

export default function Overview() {
  const navigate = useNavigate();
  return (
    <div className="grid min-h-[calc(100vh-4rem)] place-items-center bg-surface-container-lowest px-3xl py-2xl">
      <div className="flex w-full max-w-[1400px] items-center justify-center gap-[80px]">
        <div className="max-w-[620px] flex-1">
          <h1 className="font-display text-display-lg leading-[1.05] tracking-[-0.03em] text-on-surface">
            Zero-shot land-use monitoring,{" "}
            <span className="italic text-primary">grounded</span> in retrieved prior analyses.
          </h1>
          <p className="mt-xl max-w-[540px] font-body text-body-lg leading-relaxed text-on-surface-variant">
            An agentic extension of Microsoft's GeoVision Labeler. A LangGraph agent describes satellite imagery with a
            vision-language model, retrieves prior analyses from a hybrid geospatial RAG store, and classifies against
            your own taxonomy with confidence-gated fallbacks.
          </p>
          <div className="mt-2xl flex gap-md">
            <Button variant="primary" size="lg" icon={<Play size={15} />} onClick={() => navigate("/analysis")}>
              Run an Analysis
            </Button>
            <Button variant="ghost" size="lg" icon={<GitBranch size={15} />} onClick={() => navigate("/architecture")}>
              Inspect the Agent
            </Button>
          </div>
        </div>
        <Radar />
      </div>
    </div>
  );
}

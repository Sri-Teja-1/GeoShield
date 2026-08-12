import { Inbox, SlidersHorizontal } from "lucide-react";
import { Link } from "react-router-dom";
import { AnalysisCard } from "./AnalysisCard";
import { ToggleSelector } from "../analysis/ToggleSelector";
import { Button } from "../ui/Button";
import { EmptyState } from "../ui/EmptyState";
import { Eyebrow } from "../ui/Eyebrow";
import { Shimmer } from "../ui/Shimmer";
import type { useArchive } from "../../hooks/useArchive";
import type { ConfidenceTier } from "../../hooks/useArchive";

type Archive = ReturnType<typeof useArchive>;

export function AnalysisList({
  archive,
  selectedId,
  onSelect,
  onLocate,
  onOpen,
}: {
  archive: Archive;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onLocate: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex-shrink-0 border-b border-outline-variant/15 px-xl py-lg">
        <Eyebrow>§ Archive · GET /history</Eyebrow>
        <h2 className="mt-sm font-display text-headline-lg text-on-surface">Stored analyses</h2>
        <p className="mt-1 font-body text-body-sm text-on-surface-variant">
          {archive.total} {archive.total === 1 ? "analysis" : "analyses"} stored
        </p>
      </div>

      <div className="flex-shrink-0 space-y-md border-b border-outline-variant/15 px-xl py-lg">
        <div className="flex items-center gap-1.5">
          <SlidersHorizontal size={11} className="text-on-surface-variant" />
          <span className="font-mono text-label-sm font-medium uppercase tracking-[0.14em] text-on-surface-variant">
            Filters
          </span>
        </div>
        <div>
          <div className="mb-1.5 font-mono text-label-sm uppercase tracking-[0.1em] text-on-surface-variant/70">
            Confidence tier
          </div>
          <ToggleSelector<ConfidenceTier>
            value={archive.confidenceTier}
            onChange={archive.setConfidenceTier}
            options={[
              { value: "all", label: "All" },
              { value: "high", label: "High" },
              { value: "medium", label: "Medium" },
              { value: "low", label: "Low" },
            ]}
          />
        </div>
        <div>
          <div className="mb-1.5 font-mono text-label-sm uppercase tracking-[0.1em] text-on-surface-variant/70">
            Class type
          </div>
          <select
            value={archive.className ?? ""}
            onChange={(e) => archive.setClassName(e.target.value || null)}
            className="w-full rounded-md border border-outline-variant/40 bg-surface-container-low px-md py-2 font-body text-body-sm text-on-surface outline-none focus:border-primary/60"
          >
            <option value="">Any class</option>
            {archive.allClasses.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-lg py-md">
        {archive.loading ? (
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Shimmer key={i} className="h-20 w-full rounded-md" />
            ))}
          </div>
        ) : archive.analyses.length === 0 ? (
          <div className="grid h-full place-items-center">
            <EmptyState
              icon={<Inbox size={44} strokeWidth={1.5} />}
              title="No analyses yet"
              subtext="Run your first analysis to start building your archive."
              action={
                <Link to="/analysis">
                  <Button variant="tertiary">Start Analysis →</Button>
                </Link>
              }
            />
          </div>
        ) : (
          <div className="space-y-1">
            {archive.analyses.map((record) => (
              <AnalysisCard
                key={record.analysis_id}
                record={record}
                active={record.analysis_id === selectedId}
                onSelect={() => onSelect(record.analysis_id)}
                onLocate={() => onLocate(record.analysis_id)}
                onOpen={() => onOpen(record.analysis_id)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

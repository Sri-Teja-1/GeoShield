import { useState } from "react";
import { ChevronLeft } from "lucide-react";
import { ArchiveMap } from "../components/archive/ArchiveMap";
import { AnalysisList } from "../components/archive/AnalysisList";
import { HeadlineResult } from "../components/analysis/report/HeadlineResult";
import { VisualEvidence } from "../components/analysis/report/VisualEvidence";
import { LLMInterpretation } from "../components/analysis/report/LLMInterpretation";
import { PriorContext } from "../components/analysis/report/PriorContext";
import { PipelineTrace } from "../components/analysis/report/PipelineTrace";
import { Eyebrow } from "../components/ui/Eyebrow";
import { Shimmer } from "../components/ui/Shimmer";
import { useArchive } from "../hooks/useArchive";
import { getAnalysis, resolveImageUrl } from "../lib/api";
import { formatTimestamp } from "../lib/utils";
import type { FullAnalysisResponse } from "../types/api";

type FlyTarget = { lat: number; lon: number; nonce: number } | null;

function DetailReport({ full }: { full: FullAnalysisResponse }) {
  return (
    <div className="space-y-lg">
      <HeadlineResult
        result={full}
        imageUrl={resolveImageUrl(full.image_url)}
        coords={{ lat: full.lat, lon: full.lon }}
        timestamp={full.timestamp}
      />
      <VisualEvidence
        synthesizedDescription={full.synthesized_description}
        patchDescriptions={full.patch_descriptions}
        imageUrl={resolveImageUrl(full.image_url)}
      />
      <LLMInterpretation result={full} />
      <PriorContext
        retrieved={full.retrieved_context}
        radiusKm={full.retrieval_radius_km ?? 5}
        timeWindowLabel={
          full.retrieval_time_window_days ? `past ${full.retrieval_time_window_days} days` : "all time"
        }
        relaxation={full.retrieval_relaxation_applied}
      />
      <PipelineTrace
        result={full}
        elapsedMs={null}
        numPatches={full.num_patches}
        models={{ vllm: full.vllm_model, llm: full.llm_model, embedding: full.embedding_model }}
      />
    </div>
  );
}

export default function Archive() {
  const archive = useArchive();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [flyTarget, setFlyTarget] = useState<FlyTarget>(null);
  const [detail, setDetail] = useState<FullAnalysisResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [view, setView] = useState<"list" | "detail">("list");

  const locate = (id: string) => {
    const record = archive.analyses.find((a) => a.analysis_id === id);
    if (record) {
      setSelectedId(id);
      setFlyTarget({ lat: record.lat, lon: record.lon, nonce: Date.now() });
    }
  };

  const open = (id: string) => {
    setSelectedId(id);
    setView("detail");
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    locate(id);
    getAnalysis(id)
      .then(setDetail)
      .catch((e) => setDetailError((e as Error).message))
      .finally(() => setDetailLoading(false));
  };

  return (
    <div className="grid h-[calc(100vh-4rem)] grid-cols-[65fr_35fr]">
      <div className="relative border-r border-outline-variant/40">
        <ArchiveMap analyses={archive.analyses} selectedId={selectedId} onSelect={open} flyTarget={flyTarget} />
      </div>

      <div className="flex min-h-0 flex-col bg-surface-container-low">
        {view === "list" ? (
          <AnalysisList
            archive={archive}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onLocate={locate}
            onOpen={open}
          />
        ) : (
          <>
            <div className="flex flex-shrink-0 items-center justify-between border-b border-outline-variant/15 px-xl py-lg">
              <button
                onClick={() => setView("list")}
                className="inline-flex items-center gap-1.5 font-body text-body-sm text-on-surface-variant hover:text-on-surface"
              >
                <ChevronLeft size={14} /> Back to archive
              </button>
              {detail && (
                <span className="font-mono text-label-sm tracking-[0.06em] text-on-surface-variant">
                  {detail.analysis_id.slice(0, 8)}
                </span>
              )}
            </div>

            <div className="flex-1 overflow-y-auto px-lg py-lg">
              {detailError ? (
                <div className="rounded-md border border-danger/30 bg-danger/5 px-lg py-md font-body text-body-sm text-danger">
                  Could not load this analysis: {detailError}
                </div>
              ) : detailLoading || !detail ? (
                <div className="space-y-lg">
                  <Shimmer className="h-32 w-full rounded-md" />
                  <Shimmer className="h-40 w-full rounded-md" />
                  <Shimmer className="h-24 w-full rounded-md" />
                </div>
              ) : (
                <>
                  <div className="mb-lg">
                    <Eyebrow>§ Stored Analysis · GET /analyses/{detail.analysis_id.slice(0, 8)}</Eyebrow>
                    <div className="mt-1 font-mono text-label-sm text-on-surface-variant tabular-nums">
                      {formatTimestamp(detail.timestamp)}
                      {detail.llm_model ? ` · ${detail.llm_model}` : ""}
                    </div>
                  </div>
                  <DetailReport full={detail} />
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

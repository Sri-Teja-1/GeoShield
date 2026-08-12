import { useEffect, useRef, useState } from "react";
import { UploadZone } from "../components/analysis/UploadZone";
import { CoordinatePicker, type Coords } from "../components/analysis/CoordinatePicker";
import { ClassInput } from "../components/analysis/ClassInput";
import { ToggleSelector } from "../components/analysis/ToggleSelector";
import { AnalyzeButton } from "../components/analysis/AnalyzeButton";
import { ReportPanel } from "../components/analysis/report/ReportPanel";
import { Eyebrow } from "../components/ui/Eyebrow";
import { extractGeotiffCoords } from "../lib/api";
import { PIPELINE_STAGES, useAnalysis } from "../hooks/useAnalysis";

const isTiff = (f: File) => f.type === "image/tiff" || /\.tiff?$/i.test(f.name);

type RadiusKey = "500m" | "1km" | "5km" | "10km";
type TimeKey = "6M" | "1Y" | "3Y" | "All";

const RADIUS_KM: Record<RadiusKey, number> = { "500m": 0.5, "1km": 1, "5km": 5, "10km": 10 };
const TIME_DAYS: Record<TimeKey, number | null> = { "6M": 180, "1Y": 365, "3Y": 1095, All: null };
const TIME_LABEL: Record<TimeKey, string> = {
  "6M": "past 6 months",
  "1Y": "past year",
  "3Y": "past 3 years",
  All: "all time",
};

function FieldLabel({ index, label, hint }: { index: string; label: string; hint?: string }) {
  return (
    <div className="mb-md flex items-center justify-between">
      <Eyebrow>
        {index} · {label}
      </Eyebrow>
      {hint && (
        <span className="font-mono text-label-sm tracking-[0.08em] text-on-surface-variant/70">{hint}</span>
      )}
    </div>
  );
}

export default function Analysis() {
  const [file, setFile] = useState<File | null>(null);
  const [coords, setCoords] = useState<Coords | null>(null);
  const [classes, setClasses] = useState<string[]>(["forest", "urban area", "water body"]);
  const [radius, setRadius] = useState<RadiusKey>("5km");
  const [timeWindow, setTimeWindow] = useState<TimeKey>("All");

  const analysis = useAnalysis();

  // Only web-decodable formats get a live <img> thumbnail; TIFF previews after
  // processing. Created in an effect (not useMemo) so every URL is revoked.
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  useEffect(() => {
    if (file && (file.type === "image/png" || file.type === "image/jpeg")) {
      const url = URL.createObjectURL(file);
      setImageUrl(url);
      return () => URL.revokeObjectURL(url);
    }
    setImageUrl(null);
  }, [file]);

  // Guards the async GeoTIFF coordinate extraction: a slow response must not
  // overwrite coordinates after the file changed, was cleared, or was reset.
  const activeFileRef = useRef<File | null>(null);

  const handleFile = (f: File | null) => {
    setFile(f);
    activeFileRef.current = f;
    // GeoTIFF: auto-extract its embedded coordinate and pre-fill the picker.
    if (f && isTiff(f)) {
      extractGeotiffCoords(f).then((coords) => {
        if (coords && activeFileRef.current === f) setCoords(coords);
      });
    }
  };

  const canRun = !!file && !!coords && classes.length >= 2;
  // Conditional stages (cluster/retry/clip_fallback) also land in
  // completedStages, so clamp: the bar must never overshoot 100%.
  const progress = Math.min(1, analysis.completedStages.size / PIPELINE_STAGES.length);

  const hint = !file
    ? "Upload an image to continue"
    : !coords
      ? "Select coordinates to continue"
      : classes.length < 2
        ? "Add at least 2 classes"
        : null;

  const handleAnalyze = () => {
    if (!file || !coords) return;
    analysis.submit({
      image: file,
      lat: coords.lat,
      lon: coords.lon,
      classList: classes,
      retrievalRadiusKm: RADIUS_KM[radius],
      retrievalTimeWindowDays: TIME_DAYS[timeWindow],
    });
  };

  const handleReset = () => {
    analysis.reset();
    setFile(null);
    activeFileRef.current = null; // invalidate any in-flight GeoTIFF extraction
    setCoords(null); // class list / radius / time window persist (§9.2)
  };

  return (
    <div className="grid min-h-[calc(100vh-4rem)] grid-cols-[40fr_60fr]">
      {/* Left — inputs */}
      <div className="max-h-[calc(100vh-4rem)] overflow-y-auto border-r border-outline-variant/40 bg-surface-container-low px-2xl py-xl">
        <Eyebrow>§ Analysis · Configure</Eyebrow>
        <h1 className="mt-sm font-display text-display-sm text-on-surface">Run a classification</h1>
        <p className="mb-2xl mt-sm font-body text-body-sm leading-relaxed text-on-surface-variant">
          Submit a satellite image, a coordinate, and a class taxonomy. The agent fans out per-patch description,
          retrieves prior context, then classifies.
        </p>

        <div className="space-y-xl">
          <div>
            <FieldLabel index="01" label="Imagery" hint="PNG · JPEG · GeoTIFF · ≤100MB" />
            <UploadZone file={file} onFile={handleFile} />
          </div>

          <div>
            <FieldLabel index="02" label="Coordinates" hint="WGS-84 decimal" />
            <CoordinatePicker value={coords} onChange={setCoords} />
          </div>

          <div>
            <FieldLabel index="03" label="Class taxonomy" hint={`${classes.length} of 50`} />
            <ClassInput classes={classes} onChange={setClasses} />
          </div>

          <div>
            <FieldLabel index="04" label="Retrieval radius" hint="geo_radius filter" />
            <ToggleSelector
              value={radius}
              onChange={setRadius}
              options={[
                { value: "500m", label: "500m" },
                { value: "1km", label: "1km" },
                { value: "5km", label: "5km" },
                { value: "10km", label: "10km" },
              ]}
            />
          </div>

          <div>
            <FieldLabel index="05" label="Time window" hint="optional temporal filter" />
            <ToggleSelector
              value={timeWindow}
              onChange={setTimeWindow}
              options={[
                { value: "6M", label: "6M" },
                { value: "1Y", label: "1Y" },
                { value: "3Y", label: "3Y" },
                { value: "All", label: "All" },
              ]}
            />
          </div>

          <AnalyzeButton
            status={analysis.status}
            progress={progress}
            disabled={!canRun}
            hint={hint}
            onAnalyze={handleAnalyze}
            onReset={handleReset}
          />
        </div>
      </div>

      {/* Right — report */}
      <div className="max-h-[calc(100vh-4rem)] overflow-y-auto bg-surface px-xl py-xl">
        <ReportPanel
          {...analysis}
          imageUrl={imageUrl}
          coords={coords}
          radiusKm={RADIUS_KM[radius]}
          timeWindowLabel={TIME_LABEL[timeWindow]}
        />
      </div>
    </div>
  );
}

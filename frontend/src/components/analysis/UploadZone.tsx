import { useRef, useState } from "react";
import { Check, Upload, X } from "lucide-react";
import { cn } from "../../lib/utils";

const MAX_BYTES = 100 * 1024 * 1024;
const MIN_DIM = 224;
const WEB_PREVIEWABLE = ["image/png", "image/jpeg"];

/** TIFF/GeoTIFF — browsers can't decode it, so MIME may be empty; match by extension too. */
function isTiff(file: File): boolean {
  return file.type === "image/tiff" || /\.tiff?$/i.test(file.name);
}
function isAccepted(file: File): boolean {
  return WEB_PREVIEWABLE.includes(file.type) || isTiff(file);
}

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function UploadZone({ file, onFile }: { file: File | null; onFile: (file: File | null) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const validate = (candidate: File) => {
    setError(null);
    if (!isAccepted(candidate)) {
      setError("Unsupported format — PNG, JPEG, or GeoTIFF only.");
      return;
    }
    if (candidate.size > MAX_BYTES) {
      setError("File is larger than 100MB.");
      return;
    }
    // Browsers can't decode TIFF, so skip the client-side dimension check —
    // the backend validates the minimum dimension on these.
    if (isTiff(candidate)) {
      onFile(candidate);
      return;
    }
    // Check minimum dimensions before accepting (web-previewable formats).
    const url = URL.createObjectURL(candidate);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      if (img.naturalWidth < MIN_DIM || img.naturalHeight < MIN_DIM) {
        setError(`Image is too small (${img.naturalWidth}×${img.naturalHeight}); minimum is ${MIN_DIM}px.`);
        onFile(null);
      } else {
        onFile(candidate);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setError("Could not read image.");
      onFile(null);
    };
    img.src = url;
  };

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/tiff,.tif,.tiff"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) validate(f);
        }}
      />

      {file ? (
        <div className="flex items-center justify-between rounded-md border border-tertiary/40 bg-tertiary/5 px-lg py-md">
          <div className="flex min-w-0 items-center gap-md">
            <span className="grid h-9 w-9 flex-shrink-0 place-items-center rounded-full bg-tertiary/10">
              <Check size={16} className="text-tertiary" />
            </span>
            <div className="min-w-0">
              <div className="truncate font-body text-body-sm font-medium text-on-surface">{file.name}</div>
              <div className="font-mono text-label-sm text-on-surface-variant tabular-nums">{formatSize(file.size)}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              onFile(null);
              setError(null);
              if (inputRef.current) inputRef.current.value = "";
            }}
            className="grid h-7 w-7 flex-shrink-0 place-items-center rounded-md text-on-surface-variant hover:bg-on-surface/5 hover:text-danger"
            aria-label="Remove image"
          >
            <X size={15} />
          </button>
        </div>
      ) : (
        <div
          role="button"
          tabIndex={0}
          onClick={() => inputRef.current?.click()}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const f = e.dataTransfer.files?.[0];
            if (f) validate(f);
          }}
          className={cn(
            "cursor-pointer rounded-sm border border-dashed bg-surface-container-lowest px-lg py-2xl text-center transition-all duration-200",
            dragOver ? "border-primary/60 bg-primary-container/20" : "border-outline-variant/40 hover:bg-primary-container/10",
          )}
        >
          <span className="mb-md inline-grid h-10 w-10 place-items-center rounded-full bg-primary/10">
            <Upload size={16} className="text-primary" />
          </span>
          <div className="font-body text-body-md font-medium text-on-surface">
            Drop a satellite image here, or click to browse
          </div>
          <div className="mt-xs font-body text-body-sm text-on-surface-variant">
            PNG, JPEG, or GeoTIFF, up to 100MB · 224px min
          </div>
        </div>
      )}

      {error && <div className="mt-sm font-body text-label-md text-danger">{error}</div>}
    </div>
  );
}

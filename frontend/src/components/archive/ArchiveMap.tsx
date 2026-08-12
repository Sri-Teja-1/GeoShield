import L from "leaflet";
import { useEffect, useState } from "react";
import { MapContainer, Marker, TileLayer, Tooltip, useMap, useMapEvents } from "react-leaflet";
import { Crosshair, Minus, Plus } from "lucide-react";
import { GlassCard } from "../ui/GlassCard";
import { MarkerTooltip } from "./MarkerTooltip";
import { confidenceColorVar } from "../../lib/utils";
import type { RetrievedContext } from "../../types/api";

const DEFAULT_CENTER: [number, number] = [20, 10];

function reticleIcon(color: string, pulse: boolean): L.DivIcon {
  return L.divIcon({
    className: "",
    html: `<div class="reticle-marker" style="color:${color}"><div class="ring"></div><div class="dot"></div>${
      pulse ? '<div class="pulse"></div>' : ""
    }</div>`,
    iconSize: [18, 18],
    iconAnchor: [9, 9],
  });
}

function ViewportTracker({ onChange }: { onChange: (c: [number, number]) => void }) {
  const map = useMapEvents({
    moveend: () => {
      const c = map.getCenter();
      onChange([c.lat, c.lng]);
    },
  });
  return null;
}

function FlyTo({ target }: { target: { lat: number; lon: number; nonce: number } | null }) {
  const map = useMap();
  useEffect(() => {
    if (target) map.flyTo([target.lat, target.lon], 13, { duration: 0.8 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.nonce]);
  return null;
}

export function ArchiveMap({
  analyses,
  selectedId,
  onSelect,
  flyTarget,
}: {
  analyses: RetrievedContext[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  flyTarget: { lat: number; lon: number; nonce: number } | null;
}) {
  const [map, setMap] = useState<L.Map | null>(null);
  const [center, setCenter] = useState<[number, number]>(DEFAULT_CENTER);

  const glassBtn =
    "grid h-8 w-8 place-items-center rounded-md border border-outline-variant/40 bg-surface-container/90 text-on-surface-variant backdrop-blur hover:text-on-surface";

  return (
    <div className="relative h-full w-full">
      <MapContainer
        ref={setMap}
        center={DEFAULT_CENTER}
        zoom={3}
        zoomControl={false}
        className="absolute inset-0 h-full w-full"
      >
        <TileLayer
          url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
          subdomains="abcd"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> &copy; <a href="https://carto.com/attributions">CARTO</a> · dark_matter'
          maxZoom={18}
          minZoom={2}
        />
        {analyses.map((a) => (
          <Marker
            key={a.analysis_id}
            position={[a.lat, a.lon]}
            icon={reticleIcon(confidenceColorVar(a.confidence), a.confidence >= 4 || a.analysis_id === selectedId)}
            eventHandlers={{ click: () => onSelect(a.analysis_id) }}
          >
            <Tooltip direction="top" offset={[0, -10]} className="gs-tooltip" opacity={1}>
              <MarkerTooltip record={a} />
            </Tooltip>
          </Marker>
        ))}
        <ViewportTracker onChange={setCenter} />
        <FlyTo target={flyTarget} />
      </MapContainer>

      {/* Zoom controls — top-left glass */}
      <div className="absolute left-2.5 top-2.5 z-[500] flex flex-col gap-1">
        <button className={glassBtn} onClick={() => map?.zoomIn()} aria-label="Zoom in">
          <Plus size={14} />
        </button>
        <button className={glassBtn} onClick={() => map?.zoomOut()} aria-label="Zoom out">
          <Minus size={14} />
        </button>
        <button
          className={glassBtn}
          onClick={() => map?.locate({ setView: true, maxZoom: 12 })}
          aria-label="Locate me"
        >
          <Crosshair size={14} />
        </button>
      </div>

      {/* Viewport status — bottom-left glass */}
      <GlassCard className="absolute bottom-6 left-4 z-[500] min-w-[220px] !p-md">
        <div className="font-mono text-label-sm uppercase tracking-[0.14em] text-on-surface-variant">Viewport Status</div>
        <div className="mt-1.5 font-mono text-mono-sm leading-relaxed text-on-surface tabular-nums">
          <div>LAT {center[0].toFixed(4)}°</div>
          <div>LNG {center[1].toFixed(4)}°</div>
        </div>
        <div className="mt-2 flex items-center justify-between border-t border-outline-variant/15 pt-2">
          <span className="font-mono text-label-sm text-on-surface-variant">stored</span>
          <span className="rounded-sm bg-primary/15 px-2 py-0.5 font-mono text-label-md font-semibold text-primary tabular-nums">
            {analyses.length}
          </span>
        </div>
      </GlassCard>
    </div>
  );
}

import L from "leaflet";
import { useEffect, useState } from "react";
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from "react-leaflet";
import { MapPin, Pencil, X } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "../ui/dialog";
import { Button } from "../ui/Button";
import { Eyebrow } from "../ui/Eyebrow";
import { GlassCard } from "../ui/GlassCard";
import { cn } from "../../lib/utils";

export interface Coords {
  lat: number;
  lon: number;
}

const DEFAULT: Coords = { lat: 17.385, lon: 78.487 };

const pinIcon = L.divIcon({
  className: "",
  html: '<div class="pin-marker"><div class="pin-ring"></div></div>',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

function ClickCapture({ onPick }: { onPick: (lat: number, lon: number) => void }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}

function Recenter({ lat, lon }: Coords) {
  const map = useMap();
  useEffect(() => {
    map.setView([lat, lon], map.getZoom());
  }, [lat, lon, map]);
  return null;
}

function InvalidateOnMount() {
  const map = useMap();
  useEffect(() => {
    const t = setTimeout(() => map.invalidateSize(), 120);
    return () => clearTimeout(t);
  }, [map]);
  return null;
}

export function CoordinatePicker({
  value,
  onChange,
  invalid,
}: {
  value: Coords | null;
  onChange: (c: Coords) => void;
  invalid?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [lat, setLat] = useState(DEFAULT.lat);
  const [lon, setLon] = useState(DEFAULT.lon);
  const [latStr, setLatStr] = useState(String(DEFAULT.lat));
  const [lonStr, setLonStr] = useState(String(DEFAULT.lon));
  const [latErr, setLatErr] = useState("");
  const [lonErr, setLonErr] = useState("");

  useEffect(() => {
    if (!open) return;
    const s = value ?? DEFAULT;
    setLat(s.lat);
    setLon(s.lon);
    setLatStr(String(s.lat));
    setLonStr(String(s.lon));
    setLatErr("");
    setLonErr("");
  }, [open, value]);

  const pick = (newLat: number, newLon: number) => {
    setLat(newLat);
    setLon(newLon);
    setLatStr(newLat.toFixed(6));
    setLonStr(newLon.toFixed(6));
    setLatErr("");
    setLonErr("");
  };

  const handleLat = (v: string) => {
    setLatStr(v);
    const n = parseFloat(v);
    if (Number.isNaN(n) || n < -90 || n > 90) setLatErr("Latitude must be between −90 and 90");
    else {
      setLatErr("");
      setLat(n);
    }
  };

  const handleLon = (v: string) => {
    setLonStr(v);
    const n = parseFloat(v);
    if (Number.isNaN(n) || n < -180 || n > 180) setLonErr("Longitude must be between −180 and 180");
    else {
      setLonErr("");
      setLon(n);
    }
  };

  const valid = !latErr && !lonErr && latStr !== "" && lonStr !== "";

  const confirm = () => {
    if (!valid) return;
    onChange({ lat, lon });
    setOpen(false);
  };

  const inputClass = (hasError: boolean) =>
    cn(
      "w-full rounded-sm border bg-surface-container-lowest px-md py-1.5 font-mono text-mono-sm text-on-surface tabular-nums outline-none",
      hasError ? "border-danger" : "border-outline-variant/40 focus:border-primary/60",
    );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          className={cn(
            "flex w-full items-center justify-between rounded-md border px-lg py-md transition-all duration-200",
            value
              ? "border-primary/30 bg-primary/5"
              : invalid
                ? "border-danger bg-danger/5"
                : "border-outline-variant/40 bg-surface-container-low hover:bg-surface-container",
          )}
        >
          <span className="flex items-center gap-md">
            <MapPin size={14} className={value ? "text-primary" : "text-on-surface-variant"} />
            {value ? (
              <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                {value.lat.toFixed(6)}°, {value.lon.toFixed(6)}°
              </span>
            ) : (
              <span className="font-body text-body-sm text-on-surface-variant">Select Coordinates</span>
            )}
          </span>
          <span className="flex items-center gap-1.5 font-mono text-label-sm uppercase tracking-[0.08em] text-primary">
            {value ? (
              <>
                Edit <Pencil size={11} />
              </>
            ) : (
              "Pick on map →"
            )}
          </span>
        </button>
      </DialogTrigger>

      <DialogContent className="flex h-[70vh] max-h-[720px] w-[60vw] max-w-[1000px] flex-col p-0">
        <div className="flex flex-shrink-0 items-center justify-between border-b border-outline-variant/40 px-xl py-lg">
          <div>
            <Eyebrow>§ Coordinate Picker</Eyebrow>
            <DialogTitle className="mt-0.5">Select target location</DialogTitle>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="grid h-8 w-8 place-items-center rounded-md text-on-surface-variant hover:bg-on-surface/5 hover:text-on-surface"
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        <div className="relative min-h-0 flex-1">
          <MapContainer
            center={[value?.lat ?? DEFAULT.lat, value?.lon ?? DEFAULT.lon]}
            zoom={11}
            className="absolute inset-0 h-full w-full"
          >
            <TileLayer
              url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
              subdomains="abcd"
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> &copy; <a href="https://carto.com/attributions">CARTO</a>'
              maxZoom={19}
            />
            <Marker position={[lat, lon]} icon={pinIcon} />
            <ClickCapture onPick={pick} />
            <Recenter lat={lat} lon={lon} />
            <InvalidateOnMount />
          </MapContainer>

          <GlassCard className="absolute bottom-lg right-lg z-[500] w-60">
            <Eyebrow>Manual Entry</Eyebrow>
            <div className="mt-md space-y-md">
              <div>
                <label className="mb-1 block font-mono text-label-sm uppercase tracking-[0.08em] text-on-surface-variant">
                  Latitude
                </label>
                <input value={latStr} onChange={(e) => handleLat(e.target.value)} className={inputClass(!!latErr)} />
                {latErr && <div className="mt-1 font-body text-label-sm text-danger">{latErr}</div>}
              </div>
              <div>
                <label className="mb-1 block font-mono text-label-sm uppercase tracking-[0.08em] text-on-surface-variant">
                  Longitude
                </label>
                <input value={lonStr} onChange={(e) => handleLon(e.target.value)} className={inputClass(!!lonErr)} />
                {lonErr && <div className="mt-1 font-body text-label-sm text-danger">{lonErr}</div>}
              </div>
            </div>
          </GlassCard>

          <GlassCard className="absolute right-lg top-lg z-[500] !p-0">
            <span className="block px-md py-1.5 font-mono text-label-sm tracking-[0.06em] text-on-surface-variant">
              Click map or type to set coordinates
            </span>
          </GlassCard>
        </div>

        <div className="flex flex-shrink-0 items-center justify-between border-t border-outline-variant/40 px-xl py-lg">
          <span className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
            Selected: <span className="text-on-surface">{lat.toFixed(4)}°, {lon.toFixed(4)}°</span>
          </span>
          <div className="flex gap-sm">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" disabled={!valid} onClick={confirm}>
              Confirm
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

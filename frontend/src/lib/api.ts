/**
 * Typed API client. All backend calls go through here (no scattered fetch).
 *
 * Note: /analyze/stream is a POST multipart upload, so the browser's EventSource
 * (GET-only) cannot be used. We consume the SSE stream with fetch + a
 * ReadableStream reader and parse the event frames manually.
 */

import type {
  AnalyzeRequestInput,
  AnalyzeResponse,
  FullAnalysisResponse,
  HealthResponse,
  RetrievedContext,
  StreamEvent,
} from "../types/api";

const BASE_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8000";

async function asJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = await res.json();
      detail = body.detail ?? body.error ?? detail;
    } catch {
      /* ignore */
    }
    throw new Error(`${res.status}: ${detail}`);
  }
  return res.json() as Promise<T>;
}

function buildFormData(input: AnalyzeRequestInput): FormData {
  const form = new FormData();
  form.append("image", input.image);
  form.append("lat", String(input.lat));
  form.append("lon", String(input.lon));
  form.append("class_list", JSON.stringify(input.classList));
  if (input.classDescriptions) {
    form.append("class_descriptions", JSON.stringify(input.classDescriptions));
  }
  if (input.retrievalRadiusKm != null) {
    form.append("retrieval_radius_km", String(input.retrievalRadiusKm));
  }
  if (input.retrievalTimeWindowDays != null) {
    form.append("retrieval_time_window_days", String(input.retrievalTimeWindowDays));
  }
  return form;
}

/** Synchronous analysis (POST /analyze). */
export async function analyze(input: AnalyzeRequestInput): Promise<AnalyzeResponse> {
  const res = await fetch(`${BASE_URL}/analyze`, { method: "POST", body: buildFormData(input) });
  return asJson<AnalyzeResponse>(res);
}

/**
 * Streaming analysis (POST /analyze/stream). Invokes `onEvent` for each parsed
 * SSE frame. Resolves when the stream ends. Pass an AbortSignal to cancel.
 */
export async function analyzeStream(
  input: AnalyzeRequestInput,
  onEvent: (event: StreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(`${BASE_URL}/analyze/stream`, {
    method: "POST",
    body: buildFormData(input),
    signal,
  });
  if (!res.ok) {
    // Surface the server's message (rate-limit detail, 413, …), not just the
    // bare status text.
    let detail = res.statusText;
    try {
      const body = await res.json();
      detail = body.detail ?? body.error ?? detail;
    } catch {
      /* ignore non-JSON bodies */
    }
    throw new Error(`${res.status}: ${detail}`);
  }
  if (!res.body) {
    throw new Error("Streaming is not supported in this environment.");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    // SSE frames are separated by a blank line.
    let boundary: number;
    while ((boundary = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      const parsed = parseFrame(frame);
      if (parsed) onEvent(parsed);
    }
  }
}

function parseFrame(frame: string): StreamEvent | null {
  let eventName = "message";
  const dataLines: string[] = [];
  for (const line of frame.split("\n")) {
    if (line.startsWith("event:")) eventName = line.slice(6).trim();
    else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
  }
  if (dataLines.length === 0) return null;

  let data: unknown;
  try {
    data = JSON.parse(dataLines.join("\n"));
  } catch {
    return null;
  }

  if (eventName === "stage_update") return { type: "stage_update", data: data as never };
  if (eventName === "complete") return { type: "complete", data: data as AnalyzeResponse };
  if (eventName === "error") return { type: "error", data: data as never };
  return null;
}

/** GET /history with optional filters. */
export interface HistoryParams {
  lat?: number;
  lon?: number;
  radiusKm?: number;
  confidenceTier?: "all" | "high" | "medium" | "low";
  className?: string;
  limit?: number;
  offset?: number;
}

export async function getHistory(params: HistoryParams = {}): Promise<RetrievedContext[]> {
  const q = new URLSearchParams();
  if (params.lat != null) q.set("lat", String(params.lat));
  if (params.lon != null) q.set("lon", String(params.lon));
  if (params.radiusKm != null) q.set("radius_km", String(params.radiusKm));
  if (params.confidenceTier && params.confidenceTier !== "all") {
    q.set("confidence_tier", params.confidenceTier);
  }
  if (params.className) q.set("class", params.className);
  if (params.limit != null) q.set("limit", String(params.limit));
  if (params.offset != null) q.set("offset", String(params.offset));
  const res = await fetch(`${BASE_URL}/history?${q.toString()}`);
  return asJson<RetrievedContext[]>(res);
}

/** GET /analyses/{id}. */
export async function getAnalysis(id: string): Promise<FullAnalysisResponse> {
  const res = await fetch(`${BASE_URL}/analyses/${encodeURIComponent(id)}`);
  return asJson<FullAnalysisResponse>(res);
}

/** GET /health. */
export async function getHealth(): Promise<HealthResponse> {
  const res = await fetch(`${BASE_URL}/health`);
  return asJson<HealthResponse>(res);
}

/** POST /imagery/geotiff-coords — extract the WGS84 center of a GeoTIFF, or null. */
export async function extractGeotiffCoords(image: File): Promise<{ lat: number; lon: number } | null> {
  const form = new FormData();
  form.append("image", image);
  try {
    const res = await fetch(`${BASE_URL}/imagery/geotiff-coords`, { method: "POST", body: form });
    if (!res.ok) return null;
    const data = (await res.json()) as { lat: number | null; lon: number | null };
    if (data.lat == null || data.lon == null) return null;
    return { lat: data.lat, lon: data.lon };
  } catch {
    return null;
  }
}

/** Resolve a possibly-relative image URL from the backend to an absolute one. */
export function resolveImageUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith("http")) return url;
  return `${BASE_URL}${url}`;
}

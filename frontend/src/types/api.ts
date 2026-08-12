/**
 * TypeScript mirrors of the backend Pydantic response models.
 * Keep in sync with backend/models/types.py and backend/api/schemas.py.
 */

export interface RetrievedContext {
  analysis_id: string;
  timestamp: string; // ISO-8601
  lat: number;
  lon: number;
  distance_km: number | null;
  predicted_class: string;
  confidence: number; // 0–5
  description_snippet: string;
  reasoning: string;
  /** Priors this analysis retrieved; populated on /history archive cards only. */
  prior_count?: number | null;
}

export interface AnalyzeResponse {
  analysis_id: string;
  predicted_class: string;
  /** Winning meta-class when clustering refined the prediction; null otherwise. */
  predicted_meta_class: string | null;
  confidence: number; // 0–5
  reasoning: string;
  synthesized_description: string;
  retrieved_context: RetrievedContext[];
  used_clustering: boolean;
  used_retry: boolean;
  used_clip_fallback: boolean;
  alternative_classes: string[] | null;
}

export interface FullAnalysisResponse extends AnalyzeResponse {
  timestamp: string;
  lat: number;
  lon: number;
  class_list: string[];
  retrieval_relaxation_applied: string[];
  retrieval_radius_km: number | null;
  retrieval_time_window_days: number | null;
  image_ref: string | null;
  image_url: string | null;
  was_tiled: boolean;
  num_patches: number;
  patch_descriptions: string[];
  clustering_strategy: string;
  ambiguity_reason: string | null;
  vllm_model: string | null;
  llm_model: string | null;
  embedding_model: string | null;
}

export interface HealthResponse {
  status: string; // "ok" | "degraded"
  qdrant: string; // "ok" | "unreachable"
  vllm_model: string;
  llm_model: string;
  embedding_model: string;
}

/** Form inputs for the analyze endpoints. */
export interface AnalyzeRequestInput {
  image: File;
  lat: number;
  lon: number;
  classList: string[];
  classDescriptions?: Record<string, string>;
  retrievalRadiusKm?: number;
  retrievalTimeWindowDays?: number | null;
}

/** SSE event shapes from POST /analyze/stream. */
export type StageStatus = "in_progress" | "complete" | "error";

export interface StageUpdateEvent {
  stage: string;
  status: StageStatus;
  partial_result?: Record<string, unknown> | null;
}

export type StreamEvent =
  | { type: "stage_update"; data: StageUpdateEvent }
  | { type: "complete"; data: AnalyzeResponse }
  | { type: "error"; data: { error: string; details?: string } };

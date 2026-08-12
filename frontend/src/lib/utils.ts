import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Tailwind-aware className combiner (shadcn convention). */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** Confidence tier (1–5 → semantic label). */
export type ConfidenceTier = "high" | "medium" | "low";

export function confidenceTier(score: number): ConfidenceTier {
  if (score >= 4) return "high";
  if (score >= 3) return "medium";
  return "low";
}

export function confidenceLabel(score: number): string {
  return { high: "High", medium: "Medium", low: "Low" }[confidenceTier(score)];
}

/** CSS var for the semantic color of a confidence score. */
export function confidenceColorVar(score: number): string {
  return {
    high: "var(--success)",
    medium: "var(--warning)",
    low: "var(--danger)",
  }[confidenceTier(score)];
}

/** Semantic glow box-shadow for the Headline section (§3). */
export function confidenceGlow(score: number): string {
  return {
    high: "var(--glow-high)",
    medium: "var(--glow-medium)",
    low: "var(--glow-low)",
  }[confidenceTier(score)];
}

/** Format a lat/lon pair as "17.385000°, 78.487000°". */
export function formatCoords(lat: number, lon: number, digits = 6): string {
  return `${lat.toFixed(digits)}°, ${lon.toFixed(digits)}°`;
}

/** Format an ISO timestamp as a compact local datetime. */
export function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().slice(0, 16).replace("T", " ") + "Z";
}

/** Date-only (YYYY-MM-DD) from an ISO timestamp. */
export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().slice(0, 10);
}

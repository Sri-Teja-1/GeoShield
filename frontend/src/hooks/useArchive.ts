/** Fetches stored analyses for the Archive and manages the filter state. */

import { useEffect, useMemo, useState } from "react";
import { getHistory } from "../lib/api";
import type { RetrievedContext } from "../types/api";

export type ConfidenceTier = "all" | "high" | "medium" | "low";

export function useArchive() {
  const [analyses, setAnalyses] = useState<RetrievedContext[]>([]);
  const [allClasses, setAllClasses] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confidenceTier, setConfidenceTier] = useState<ConfidenceTier>("all");
  const [className, setClassName] = useState<string | null>(null);

  // Distinct classes for the dropdown — fetched once, unfiltered.
  useEffect(() => {
    getHistory({ limit: 200 })
      .then((all) => setAllClasses([...new Set(all.map((a) => a.predicted_class))].sort()))
      .catch(() => setAllClasses([]));
  }, []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    getHistory({ confidenceTier, className: className ?? undefined, limit: 200 })
      .then((data) => {
        if (!alive) return;
        setAnalyses(data);
        setError(null);
      })
      .catch((e) => alive && setError((e as Error).message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [confidenceTier, className]);

  const total = useMemo(() => analyses.length, [analyses]);

  return {
    analyses,
    allClasses,
    loading,
    error,
    total,
    confidenceTier,
    setConfidenceTier,
    className,
    setClassName,
  };
}

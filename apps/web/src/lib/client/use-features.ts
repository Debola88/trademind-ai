"use client";

import { useEffect, useState } from "react";

export type Features = { cfd: boolean; community: boolean; nlStrategy: boolean };

const OFF: Features = { cfd: false, community: false, nlStrategy: false };
let cached: Promise<Features> | null = null;

/** The deployment's feature switches, read once per page load from the session. */
export function useFeatures(): Features | null {
  const [features, setFeatures] = useState<Features | null>(null);
  useEffect(() => {
    cached ??= fetch("/api/auth/session", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { features?: Features } | null) => ({ ...OFF, ...(body?.features ?? {}) }))
      .catch(() => OFF);
    let live = true;
    void cached.then((value) => live && setFeatures(value));
    return () => {
      live = false;
    };
  }, []);
  return features;
}

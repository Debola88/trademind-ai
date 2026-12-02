"use client";

import { useCallback, useEffect, useState } from "react";
import { strategiesApi, type DeploymentDetail } from "@/lib/client/strategies-api";

/** Everything about the running strategy in focus, refreshed every minute while the page is visible. */
export function useFocusedDeployment(deploymentId: string) {
  const [detail, setDetail] = useState<DeploymentDetail | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setDetail(await strategiesApi.detail(deploymentId));
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "This strategy could not be loaded.");
    }
  }, [deploymentId]);

  useEffect(() => {
    setDetail(null);
    void load();
    const poll = setInterval(() => document.visibilityState === "visible" && void load(), 60_000);
    return () => clearInterval(poll);
  }, [load]);

  return { detail, error, reload: load };
}

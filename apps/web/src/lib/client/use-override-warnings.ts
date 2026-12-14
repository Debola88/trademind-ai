"use client";

import { useEffect, useState } from "react";
import type { OverrideWarnings } from "@trademind/shared/journal/override";

/** The person's journal-based override warnings; empty until loaded, and when the request fails. */
export function useOverrideWarnings(): OverrideWarnings {
  const [warnings, setWarnings] = useState<OverrideWarnings>({ reject: null, manual: null });
  useEffect(() => {
    let cancelled = false;
    fetch("/api/journal/warnings", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: OverrideWarnings | null) => {
        if (!cancelled && body) setWarnings({ reject: body.reject ?? null, manual: body.manual ?? null });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  return warnings;
}

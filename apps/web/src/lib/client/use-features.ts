"use client";

import { useEffect, useState } from "react";

export type Features = { cfd: boolean; community: boolean; nlStrategy: boolean; aiReviews: boolean; telegram: boolean };
export type AccountRole = "user" | "staff" | "superadmin";

const OFF: Features = { cfd: false, community: false, nlStrategy: false, aiReviews: false, telegram: false };

type Session = { features: Features; role: AccountRole };
let cached: Promise<Session> | null = null;

/** The signed-in session, read once per page load and shared by the hooks below. */
function loadSession() {
  cached ??= fetch("/api/auth/session", { cache: "no-store" })
    .then((response) => (response.ok ? response.json() : null))
    .then((body: { features?: Features; user?: { role?: AccountRole } } | null): Session => {
      const role = body?.user?.role;
      return { features: { ...OFF, ...(body?.features ?? {}) }, role: role === "staff" || role === "superadmin" ? role : "user" };
    })
    .catch((): Session => ({ features: OFF, role: "user" }));
  return cached;
}

function useSession<T>(pick: (session: Session) => T): T | null {
  const [value, setValue] = useState<T | null>(null);
  useEffect(() => {
    let live = true;
    void loadSession().then((session) => {
      if (live) setValue(() => pick(session));
    });
    return () => {
      live = false;
    };
    // `pick` is a fixed selector for each hook below, so this runs once.
  }, []);
  return value;
}

/** The deployment's feature switches, read once per page load from the session. */
export function useFeatures(): Features | null {
  return useSession((session) => session.features);
}

/** The account's role, for showing the way into the admin console. The console checks access itself. */
export function useAccountRole(): AccountRole | null {
  return useSession((session) => session.role);
}

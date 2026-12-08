"use client";

import { useEffect } from "react";
import { isOnline, PRESENCE_HEARTBEAT_MS } from "@trademind/shared/community/rules";
import type { Presence } from "@/lib/client/community-api";
import { apiCall } from "@/lib/client/http";
import { relativeTime } from "@/lib/client/format";
import { cn } from "../ui/button";

/** "Online", or when the person was last seen. Recomputed from the time, not trusted from the server. */
export function presenceLabel(presence: Presence | null | undefined, now = Date.now()) {
  if (!presence) return null;
  if (isOnline(presence.lastSeenAt, now)) return "Online";
  if (!presence.lastSeenAt) return "Not seen yet";
  const when = relativeTime(presence.lastSeenAt, now);
  return `Last seen ${when === "Just now" ? "just now" : when}`;
}

/** A small dot: green when online, hollow when not. Nothing when status is hidden. */
export function PresenceDot({ presence, className }: { presence: Presence | null | undefined; className?: string }) {
  if (!presence) return null;
  const online = isOnline(presence.lastSeenAt);
  return (
    <span
      className={cn("inline-block h-2 w-2 shrink-0 rounded-full", online ? "bg-emerald-400" : "border border-zinc-600", className)}
      role="img"
      aria-label={presenceLabel(presence) ?? undefined}
      title={presenceLabel(presence) ?? undefined}
    />
  );
}

/**
 * Tells the server the user is active while the app is open and visible, so
 * their connections see them online. Pauses in a background tab.
 */
export function usePresenceHeartbeat(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const beat = () => {
      if (document.visibilityState === "visible") void apiCall("/api/activity", { method: "POST" }).catch(() => {});
    };
    beat();
    const timer = setInterval(beat, PRESENCE_HEARTBEAT_MS);
    document.addEventListener("visibilitychange", beat);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", beat);
    };
  }, [enabled]);
}

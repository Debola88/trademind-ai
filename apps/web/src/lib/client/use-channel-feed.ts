"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { communityApi, type MessageView } from "./community-api";

const POLL_MS = 3_000;

/**
 * Messages in one channel, kept current by polling every few seconds while
 * the tab is visible. A realtime service (Ably, Pusher) can replace the
 * polling later without changing any component: only this hook knows.
 */
export function useChannelFeed(channelId: string | null) {
  const [messages, setMessages] = useState<MessageView[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [hasOlder, setHasOlder] = useState(true);
  // Messages a moderator pinned in this channel (at most three), kept current by the poll.
  const [pinned, setPinned] = useState<MessageView[]>([]);
  const newest = useRef<string | null>(null);
  // The server's time at the last check, for asking which messages were deleted since.
  const syncedAt = useRef<string | null>(null);

  const seen = useRef(new Set<string>());

  /** Adds messages, replacing any already shown with the same id, oldest first. Returns how many were new. */
  const merge = useCallback((incoming: MessageView[]) => {
    const fresh = incoming.filter((message) => !seen.current.has(message.id)).length;
    for (const message of incoming) seen.current.add(message.id);
    if (incoming.length === 0) return 0;
    setMessages((current) => {
      const byId = new Map(current.map((message) => [message.id, message]));
      for (const message of incoming) byId.set(message.id, message);
      const all = [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      newest.current = all.at(-1)?.createdAt ?? newest.current;
      return all;
    });
    return fresh;
  }, []);

  /** Removes messages deleted since the last check, here or on someone else's screen. */
  const dropDeleted = useCallback((ids: string[], serverTime: string) => {
    syncedAt.current = serverTime;
    if (ids.length === 0) return;
    const gone = new Set(ids);
    setMessages((current) => current.filter((message) => !gone.has(message.id)));
  }, []);

  const pollNew = useCallback(async () => {
    if (!channelId) return;
    try {
      const { messages: incoming, deleted, serverTime, pinned: pins } = await communityApi.messages(channelId, {
        ...(newest.current ? { after: newest.current } : {}),
        ...(syncedAt.current ? { deletedSince: syncedAt.current } : {}),
      });
      dropDeleted(deleted, serverTime);
      if (pins) setPinned(pins);
      if (merge(incoming) > 0) void communityApi.read(channelId).catch(() => {});
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "New messages could not be loaded.");
    }
  }, [channelId, merge, dropDeleted]);

  useEffect(() => {
    setMessages([]);
    setPinned([]);
    newest.current = null;
    syncedAt.current = null;
    seen.current = new Set();
    setHasOlder(true);
    if (!channelId) return;
    let live = true;
    setLoading(true);
    communityApi
      .messages(channelId)
      .then(({ messages: first, serverTime, pinned: pins }) => {
        if (!live) return;
        syncedAt.current = serverTime;
        setPinned(pins ?? []);
        merge(first);
        setHasOlder(first.length >= 50);
        void communityApi.read(channelId).catch(() => {});
      })
      .catch((cause) => live && setError(cause instanceof Error ? cause.message : "Messages could not be loaded."))
      .finally(() => live && setLoading(false));
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void pollNew();
    }, POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [channelId, merge, pollNew]);

  const loadOlder = useCallback(async () => {
    if (!channelId || messages.length === 0) return;
    const { messages: older } = await communityApi.messages(channelId, { before: messages[0].createdAt });
    setHasOlder(older.length >= 50);
    merge(older);
  }, [channelId, messages, merge]);

  /** Shows the user's own message straight away instead of waiting for the next poll. */
  const refresh = pollNew;

  return { messages, pinned, loading, error, hasOlder, loadOlder, refresh, setMessages };
}

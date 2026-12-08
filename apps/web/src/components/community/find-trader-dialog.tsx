"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { normalizeUsername } from "@trademind/shared/community/rules";
import { communityApi, type ConnectionState, type PersonResult } from "@/lib/client/community-api";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";

/**
 * Finding a trader by username to message them. Messages need an accepted
 * connection, so the button follows the connection: Connect, then (once they
 * accept) Message.
 */
export function FindTraderDialog({
  onClose,
  onOpenChannel,
  onOpenProfile,
}: {
  onClose: () => void;
  onOpenChannel: (channelId: string) => void;
  onOpenProfile: (username: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<PersonResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const term = normalizeUsername(query);

  useEffect(() => {
    if (term.length < 2) {
      setPeople(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    const controller = new AbortController();
    const timer = setTimeout(() => {
      communityApi
        .searchPeople(term, controller.signal)
        .then((result) => {
          setPeople(result.people);
          setError("");
        })
        .catch((cause) => {
          if (controller.signal.aborted) return;
          setError(cause instanceof Error ? cause.message : "Search did not work.");
        })
        .finally(() => !controller.signal.aborted && setSearching(false));
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [term]);

  const setState = (username: string, connection: ConnectionState) =>
    setPeople((current) => current?.map((person) => (person.username === username ? { ...person, connection } : person)) ?? null);

  async function act(person: PersonResult, action: "request" | "accept" | "message") {
    setBusy(person.username);
    setError("");
    try {
      const result = await communityApi.person(person.username, action);
      if (action === "message" && result.channelId) {
        onOpenChannel(result.channelId);
        onClose();
        return;
      }
      if (result.connection) setState(person.username, result.connection);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That did not work.");
    } finally {
      setBusy(null);
    }
  }

  const actionFor = (person: PersonResult) => {
    const disabled = busy === person.username;
    switch (person.connection) {
      case "connected":
        return <Button size="sm" className="h-7 px-2.5 text-[11px]" disabled={disabled} onClick={() => void act(person, "message")}>Message</Button>;
      case "incoming":
        return <Button size="sm" className="h-7 px-2.5 text-[11px]" disabled={disabled} onClick={() => void act(person, "accept")}>Accept request</Button>;
      case "requested":
        return <span className="text-[11px] text-zinc-500">Request sent</span>;
      case "blocked":
        return <span className="text-[11px] text-zinc-500">Blocked</span>;
      default:
        return <Button size="sm" variant="secondary" className="h-7 px-2.5 text-[11px]" disabled={disabled} onClick={() => void act(person, "request")}>Connect</Button>;
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-110">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">New message</DialogTitle>
          <DialogDescription className="text-[11px] leading-5 text-zinc-400">
            Find a trader by username. You can message each other once they accept your connection request.
          </DialogDescription>
        </DialogHeader>
        <label className="mt-4 flex h-9 items-center gap-2 rounded-md border border-zinc-700 bg-zinc-950/80 px-3 focus-within:ring-2 focus-within:ring-brand-400">
          <Search size={14} className="text-zinc-500" aria-hidden="true" />
          <span className="sr-only">Username</span>
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value.slice(0, 40))}
            placeholder="@username"
            autoComplete="off"
            spellCheck={false}
            className="h-full min-w-0 flex-1 bg-transparent font-mono text-sm text-zinc-100 outline-none"
          />
        </label>
        <div className="mt-3 min-h-24" aria-live="polite">
          {term.length < 2 ? (
            <p className="py-6 text-center text-[11px] text-zinc-500">Type at least two letters of their username.</p>
          ) : searching && !people ? (
            <div className="h-16 animate-pulse rounded bg-zinc-900/60" />
          ) : people && people.length === 0 ? (
            <p className="py-6 text-center text-[11px] text-zinc-500">No trader starts with “{term}”.</p>
          ) : (
            <ul className="divide-y divide-zinc-800">
              {people?.map((person) => (
                <li key={person.username} className="flex items-center justify-between gap-3 py-2">
                  <button type="button" onClick={() => { onOpenProfile(person.username); onClose(); }} className="min-w-0 text-left hover:underline">
                    <span className="block truncate text-[12px] text-zinc-100">{person.displayName ?? `@${person.username}`}</span>
                    <span className="block truncate font-mono text-[10px] text-zinc-500">@{person.username}</span>
                  </button>
                  <span className="shrink-0">{actionFor(person)}</span>
                </li>
              ))}
            </ul>
          )}
          {error && <p className="mt-2 text-[11px] text-rose-300" role="alert">{error}</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

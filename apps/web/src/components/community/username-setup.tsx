"use client";

import { useState } from "react";
import { usernameProblem } from "@trademind/shared/community/rules";
import { communityApi, type Me } from "@/lib/client/community-api";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

/** Choosing a username, the one step before joining the community. */
export function UsernameSetup({ onDone }: { onDone: (me: Me) => void }) {
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const problem = username ? usernameProblem(username) : null;

  async function save() {
    setBusy(true);
    setError("");
    try {
      const { me } = await communityApi.updateMe({ username, displayName: displayName || null });
      onDone(me);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The username could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel mx-auto max-w-120">
      <h2 className="text-[14px] font-semibold text-zinc-100">Choose your username</h2>
      <p className="mt-1 text-[12px] leading-5 text-zinc-400">
        This is how other traders see and mention you. It is permanent, so pick one you are happy with. Your email is never shown.
      </p>
      <form
        className="mt-4 space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!problem && username) void save();
        }}
      >
        <label className="block text-[11px] text-zinc-300">
          Username
          <span className="mt-1 flex h-9 items-center rounded-md border border-zinc-700 bg-zinc-950/80 pl-3 focus-within:ring-2 focus-within:ring-brand-400">
            <span className="font-mono text-sm text-zinc-500">@</span>
            <input
              value={username}
              onChange={(event) => setUsername(event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 20))}
              className="h-full min-w-0 flex-1 bg-transparent px-1 font-mono text-sm text-zinc-100 outline-none"
              placeholder="ada_fx"
              autoComplete="off"
              aria-invalid={Boolean(problem)}
              aria-describedby="username-hint"
            />
          </span>
          <span id="username-hint" className={problem ? "mt-1 block text-rose-300" : "mt-1 block text-zinc-500"}>
            {problem ?? "3–20 lowercase letters, numbers and underscores."}
          </span>
        </label>
        <label className="block text-[11px] text-zinc-300">
          Display name <span className="text-zinc-500">(optional)</span>
          <Input value={displayName} onChange={(event) => setDisplayName(event.target.value.slice(0, 40))} className="mt-1 h-9 text-sm" placeholder="Ada" />
        </label>
        {error && <p className="text-[11px] text-rose-300" role="alert">{error}</p>}
        <Button type="submit" size="sm" disabled={busy || !username || Boolean(problem)}>{busy ? "Saving…" : "Join the community"}</Button>
      </form>
      <p className="mt-4 border-t border-zinc-800 pt-3 text-[10px] leading-4 text-zinc-500">
        Community rules: be respectful, no spam or promotion of paid signals, and remember that nothing posted here is financial advice.
      </p>
    </section>
  );
}

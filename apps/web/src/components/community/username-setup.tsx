"use client";

import { useState } from "react";
import { communityApi, type Me } from "@/lib/client/community-api";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { UsernameField, usernameUsable, type UsernameStatus } from "./username-field";

/** Choosing a username, the one step before joining the community. */
export function UsernameSetup({ onDone }: { onDone: (me: Me) => void }) {
  const [username, setUsername] = useState("");
  const [status, setStatus] = useState<UsernameStatus>("empty");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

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
        This is how other traders find, see and mention you. You can change it later. Your email is never shown.
      </p>
      <form
        className="mt-4 space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (usernameUsable(status)) void save();
        }}
      >
        <UsernameField value={username} onChange={setUsername} current={null} onStatus={setStatus} />
        <label className="block text-[11px] text-zinc-300">
          Display name <span className="text-zinc-500">(optional)</span>
          <Input value={displayName} onChange={(event) => setDisplayName(event.target.value.slice(0, 40))} className="mt-1 h-9 text-sm" placeholder="Ada" />
        </label>
        {error && <p className="text-[11px] text-rose-300" role="alert">{error}</p>}
        <Button type="submit" size="sm" disabled={busy || !usernameUsable(status)}>{busy ? "Saving…" : "Join the community"}</Button>
      </form>
      <p className="mt-4 border-t border-zinc-800 pt-3 text-[10px] leading-4 text-zinc-500">
        Community rules: be respectful, no spam or promotion of paid signals, and remember that nothing posted here is financial advice.
      </p>
    </section>
  );
}

"use client";

import { useState } from "react";
import { USERNAME_HOLD_DAYS } from "@trademind/shared/community/rules";
import { communityApi, type Me } from "@/lib/client/community-api";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { Input } from "../ui/input";
import { UsernameField, usernameUsable, type UsernameStatus } from "./username-field";

/** Changing your username, display name and bio. */
export function EditProfileDialog({ me, onClose, onSaved }: { me: Me; onClose: () => void; onSaved: (me: Me) => void }) {
  const [username, setUsername] = useState(me.username ?? "");
  const [status, setStatus] = useState<UsernameStatus>("unchanged");
  const [displayName, setDisplayName] = useState(me.displayName ?? "");
  const [bio, setBio] = useState(me.bio ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const changingName = Boolean(me.username) && username !== me.username;

  async function save() {
    setBusy(true);
    setError("");
    try {
      const result = await communityApi.updateMe({
        username: username !== me.username ? username : undefined,
        displayName: displayName.trim() || null,
        bio: bio.trim() || null,
      });
      onSaved(result.me);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your profile could not be saved.");
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-w-110">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">Edit your profile</DialogTitle>
          <DialogDescription className="text-[11px] leading-5 text-zinc-400">Other traders see this on your profile and next to your messages.</DialogDescription>
        </DialogHeader>
        <form
          id="edit-profile"
          className="mt-4 space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (usernameUsable(status)) void save();
          }}
        >
          <UsernameField value={username} onChange={setUsername} current={me.username} onStatus={setStatus} />
          {changingName && (
            <p className="-mt-1 rounded-md border border-zinc-800 bg-zinc-900/60 p-2 text-[10px] leading-4 text-zinc-400">
              Your messages, connections and conversations move to the new name. Old @mentions of @{me.username} will no longer link to you.
              @{me.username} stays reserved for you for {USERNAME_HOLD_DAYS} days, so you can switch back.
            </p>
          )}
          <label className="block text-[11px] text-zinc-300">
            Display name <span className="text-zinc-500">(optional)</span>
            <Input value={displayName} onChange={(event) => setDisplayName(event.target.value.slice(0, 40))} className="mt-1 h-9 text-sm" placeholder="Ada" />
          </label>
          <label className="block text-[11px] text-zinc-300">
            Bio <span className="text-zinc-500">(optional, {280 - bio.length} left)</span>
            <textarea
              value={bio}
              onChange={(event) => setBio(event.target.value.slice(0, 280))}
              rows={3}
              className="mt-1 w-full rounded-md border border-zinc-700 bg-zinc-950/80 p-2 text-[12px] text-zinc-100 outline-none focus:ring-2 focus:ring-brand-400"
              placeholder="What you trade and how."
            />
          </label>
          {error && <p className="text-[11px] text-rose-300" role="alert">{error}</p>}
        </form>
        <DialogFooter className="mt-4">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" form="edit-profile" size="sm" disabled={busy || !usernameUsable(status)}>{busy ? "Saving…" : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

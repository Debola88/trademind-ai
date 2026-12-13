"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { communityApi, type Profile } from "@/lib/client/community-api";
import { ratio, signedR } from "@/lib/client/format";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import { useConfirm } from "../ui/confirm-dialog";
import { PresenceDot, presenceLabel } from "./presence";
import { ReportDialog } from "./report-dialog";

const initials = (name: string) => name.replace(/[^a-z0-9]/gi, "").slice(0, 2).toUpperCase();
const joined = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { month: "short", year: "numeric" });

/**
 * A trader's profile: bio, shared strategies, and connect / message / block.
 * Shown in a dialog from the community, and as its own page at /u/<username>.
 */
export function ProfileView({
  username,
  variant,
  onOpenChannel,
  onDone,
}: {
  username: string;
  variant: "dialog" | "page";
  onOpenChannel: (channelId: string) => void;
  /** Called after leaving for a conversation (the dialog closes itself). */
  onDone?: () => void;
}) {
  const [confirm, confirmDialog] = useConfirm();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reporting, setReporting] = useState(false);

  const load = useCallback(async () => {
    try {
      setProfile((await communityApi.profile(username)).profile);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "This profile could not be loaded.");
    }
  }, [username]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(action: "request" | "accept" | "decline" | "remove" | "block" | "unblock" | "message") {
    if (action === "block" && !(await confirm({ title: `Block @${username}?`, body: "You will no longer see their messages, they cannot message you, and your connection is removed.", confirmLabel: "Block", tone: "danger" }))) return;
    setBusy(true);
    setError("");
    try {
      const result = await communityApi.person(username, action);
      if (action === "message" && result.channelId) {
        onOpenChannel(result.channelId);
        onDone?.();
        return;
      }
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That did not work.");
    } finally {
      setBusy(false);
    }
  }

  const state = profile?.connection;
  const name = profile?.displayName ?? `@${username}`;
  const subtitle = `@${username}${profile ? ` · joined ${joined(profile.joinedAt)}` : ""}`;
  // Online status is shown only between connected traders.
  const status = profile?.presence && state !== "self" ? (
    <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-zinc-400">
      <PresenceDot presence={profile.presence} /> {presenceLabel(profile.presence)}
    </span>
  ) : null;
  const avatar = (
    <span className={`grid shrink-0 place-items-center rounded-full bg-zinc-800 font-mono text-zinc-200 ${variant === "page" ? "h-16 w-16 text-[18px]" : "h-11 w-11 text-[13px]"}`} aria-hidden="true">
      {initials(username)}
    </span>
  );

  return (
    <>
      {confirmDialog}
      {variant === "dialog" ? (
        <DialogHeader>
          <div className="flex items-center gap-3">
            {avatar}
            <div className="min-w-0 flex-1">
              <DialogTitle className="text-sm font-semibold">{name}</DialogTitle>
              <DialogDescription className="font-mono text-[11px] text-zinc-500">{subtitle}</DialogDescription>
              {status}
            </div>
            <Link href={`/u/${encodeURIComponent(username)}`} onClick={onDone} className="inline-flex shrink-0 items-center gap-1 text-[11px] text-brand-300 hover:underline">
              Full profile <ArrowUpRight size={12} />
            </Link>
          </div>
        </DialogHeader>
      ) : (
        <div className="flex items-center gap-4">
          {avatar}
          <div className="min-w-0">
            <h2 className="text-[20px] font-semibold tracking-tight text-zinc-50">{name}</h2>
            <p className="font-mono text-[12px] text-zinc-500">{subtitle}</p>
            {status}
          </div>
        </div>
      )}
      {error && <p className="mt-3 text-[11px] text-rose-300" role="alert">{error}</p>}
      {profile && (
        <>
          {profile.bio && <p className="mt-3 max-w-2xl whitespace-pre-wrap text-[12.5px] leading-6 text-zinc-300">{profile.bio}</p>}
          {state !== "self" && (
            <div className="mt-4 flex flex-wrap gap-2">
              {state === "none" && <Button size="sm" disabled={busy} onClick={() => void act("request")}>Connect</Button>}
              {state === "requested" && <Button size="sm" variant="secondary" disabled>Request sent</Button>}
              {state === "incoming" && (
                <>
                  <Button size="sm" disabled={busy} onClick={() => void act("accept")}>Accept request</Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act("decline")}>Decline</Button>
                </>
              )}
              {state === "connected" && (
                <>
                  <Button size="sm" disabled={busy} onClick={() => void act("message")}>Message</Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act("remove")}>Remove connection</Button>
                </>
              )}
              {state === "blocked" ? (
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act("unblock")}>Unblock</Button>
              ) : (
                <Button size="sm" variant="ghost" className="text-rose-200" disabled={busy} onClick={() => void act("block")}>Block</Button>
              )}
              <Button size="sm" variant="ghost" className="text-rose-200" disabled={busy} onClick={() => setReporting(true)}>Report</Button>
            </div>
          )}
          {state === "requested" && <p className="mt-2 text-[11px] text-zinc-500">You can message @{username} once they accept your request.</p>}
          {reporting && <ReportDialog target={{ kind: "user", username }} onClose={() => setReporting(false)} />}
          <section className="mt-6">
            <h3 className="text-[11px] font-medium text-zinc-400">Shared strategies</h3>
            {profile.sharedStrategies.length === 0 ? (
              <p className="mt-1 text-[11px] text-zinc-500">None yet.</p>
            ) : (
              <ul className="mt-2 divide-y divide-zinc-800">
                {profile.sharedStrategies.map((item) => (
                  <li key={item.messageId} className="flex items-center justify-between gap-3 py-2 text-[11px]">
                    <span className="min-w-0">
                      <span className="block truncate text-zinc-200">{item.name}</span>
                      <span className="font-mono text-zinc-500 tabular-nums">
                        {item.entryTimeframe}{item.test ? ` · ${item.test.tradeCount ?? 0} trades · ${signedR(item.test.avgR)} · PF ${ratio(item.test.profitFactor)}${item.test.verified ? " · verified" : " · not verified"}` : " · not tested"}
                      </span>
                    </span>
                    <button type="button" className="shrink-0 text-brand-300 hover:underline" onClick={() => { onOpenChannel(item.channelId); onDone?.(); }}>View</button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </>
  );
}

export function ProfileDialog({ username, onClose, onOpenChannel }: { username: string; onClose: () => void; onOpenChannel: (channelId: string) => void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-120">
        <ProfileView username={username} variant="dialog" onOpenChannel={onOpenChannel} onDone={onClose} />
      </DialogContent>
    </Dialog>
  );
}

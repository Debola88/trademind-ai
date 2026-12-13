"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AtSign, Contact, Hash, Megaphone, Pencil, Pin, Plus, Users } from "lucide-react";
import { communityApi, type ChannelView, type Me, type MessageView } from "@/lib/client/community-api";
import { useChannelFeed } from "@/lib/client/use-channel-feed";
import { useFeatures } from "@/lib/client/use-features";
import { cn } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import { Composer } from "./composer";
import { EditProfileDialog } from "./edit-profile-dialog";
import { FindTraderDialog } from "./find-trader-dialog";
import { PresenceDot, presenceLabel } from "./presence";
import { ReportDialog, type ReportTarget } from "./report-dialog";
import { MessageItem } from "./message-item";
import { ProfileDialog } from "./profile-dialog";
import { SidePanel } from "./side-panel";
import { UsernameSetup } from "./username-setup";
import { useConfirm } from "../ui/confirm-dialog";

const GROUP_WINDOW_MS = 5 * 60_000;
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

/**
 * The community: channels and direct messages on the left, the conversation
 * in the middle, people (and moderation) on the right. On small screens the
 * channel list becomes a picker above the conversation.
 */
export function CommunityPage() {
  const [confirm, confirmDialog] = useConfirm();
  const features = useFeatures();
  const [me, setMe] = useState<Me | null>(null);
  const [channels, setChannels] = useState<ChannelView[] | null>(null);
  const [channelId, setChannelId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [replyTo, setReplyTo] = useState<MessageView | null>(null);
  const [profileOf, setProfileOf] = useState<string | null>(null);
  const [reporting, setReporting] = useState<ReportTarget | null>(null);
  const [editingProfile, setEditingProfile] = useState(false);
  const [finding, setFinding] = useState(false);
  // Narrow screens: requests, connections and reports open in a dialog (the side column is hidden).
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const feed = useChannelFeed(me?.username ? channelId : null);
  const bottom = useRef<HTMLDivElement>(null);

  /** Moderators: pin or unpin, then refresh so the pinned bar updates at once. */
  const togglePin = async (messageId: string, pin: boolean) => {
    try {
      await communityApi.messageAction(messageId, { action: pin ? "pin" : "unpin" });
      await feed.refresh();
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "That could not be pinned.");
    }
  };

  const loadChannels = useCallback(async () => {
    try {
      const result = await communityApi.channels();
      setChannels(result.channels);
      setChannelId((current) => current ?? new URLSearchParams(window.location.search).get("channel") ?? result.channels.find((channel) => channel.slug === "general")?.id ?? result.channels[0]?.id ?? null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Channels could not be loaded.");
    }
  }, []);

  useEffect(() => {
    if (!features?.community) return;
    communityApi.me().then(({ me: value }) => setMe(value)).catch((cause) => setError(cause instanceof Error ? cause.message : "The community could not be loaded."));
    const user = new URLSearchParams(window.location.search).get("user");
    if (user) setProfileOf(user);
  }, [features]);

  useEffect(() => {
    if (!me?.username) return;
    void loadChannels();
    const timer = setInterval(() => document.visibilityState === "visible" && void loadChannels(), 20_000);
    return () => clearInterval(timer);
  }, [me, loadChannels]);

  // Keep the newest message in view as messages arrive.
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [feed.messages.length, channelId]);

  const channel = channels?.find((item) => item.id === channelId) ?? null;
  const byId = useMemo(() => new Map(feed.messages.map((message) => [message.id, message])), [feed.messages]);

  if (features && !features.community) {
    return <section className="panel"><p className="text-[12px] text-zinc-400">The community is not open yet.</p></section>;
  }
  if (error && !me) return <section className="panel"><p className="text-[12px] text-rose-300" role="alert">{error}</p></section>;
  if (!me) return <div className="h-96 animate-pulse rounded-lg bg-zinc-900/50" aria-label="Loading" />;
  if (!me.username) return <UsernameSetup onDone={setMe} />;

  const composerBlocked = me.bannedUntil
    ? `You can post again after ${new Date(me.bannedUntil).toLocaleString("en-GB")}.`
    : channel?.readOnly && !me.isModerator
      ? "Only the CorraTrade team posts here."
      : null;

  const publicChannels = channels?.filter((item) => item.kind === "public") ?? [];
  const directMessages = channels?.filter((item) => item.kind === "dm") ?? [];

  const channelButton = (item: ChannelView) => (
    <li key={item.id}>
      <button
        type="button"
        onClick={() => { setChannelId(item.id); setReplyTo(null); }}
        aria-current={item.id === channelId ? "page" : undefined}
        className={cn("flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-[12px]", item.id === channelId ? "bg-zinc-800 text-zinc-100" : item.unread ? "text-zinc-100" : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200")}
      >
        {item.kind === "dm" ? <AtSign size={12} aria-hidden="true" /> : item.readOnly ? <Megaphone size={12} aria-hidden="true" /> : <Hash size={12} aria-hidden="true" />}
        <span className={cn("min-w-0 flex-1 truncate", item.unread > 0 && "font-medium")}>{item.name}</span>
        {item.kind === "dm" && <PresenceDot presence={item.otherPresence} />}
        {item.unread > 0 && item.id !== channelId && (
          <span className="rounded-full bg-brand-300 px-1.5 font-mono text-[9px] font-bold leading-4 text-zinc-950 tabular-nums">{item.unread > 99 ? "99+" : item.unread}</span>
        )}
      </button>
    </li>
  );

  return (
    <div className="grid h-[calc(100svh-18rem)] min-h-[26rem] lg:h-[calc(100svh-15rem)] overflow-hidden rounded-lg border border-zinc-800 bg-[var(--surface)] lg:grid-cols-[13rem_minmax(0,1fr)_15rem]">
      {confirmDialog}
      <nav className="hidden overflow-y-auto border-r border-zinc-800 p-2 lg:block" aria-label="Channels">
        <div className="mb-3 flex items-center justify-between gap-2 rounded-md border border-zinc-800 px-2 py-1.5">
          <span className="min-w-0">
            <span className="block truncate text-[12px] text-zinc-100">{me.displayName ?? `@${me.username}`}</span>
            <span className="block truncate font-mono text-[10px] text-zinc-500">@{me.username}</span>
          </span>
          <button type="button" onClick={() => setEditingProfile(true)} className="shrink-0 rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100" aria-label="Edit your profile" title="Edit your profile">
            <Pencil size={12} aria-hidden="true" />
          </button>
        </div>
        <p className="px-2 pb-1 pt-1 text-[10px] font-medium uppercase tracking-wide text-zinc-500">Channels</p>
        <ul className="space-y-0.5">{publicChannels.map(channelButton)}</ul>
        <div className="mt-4 flex items-center justify-between px-2 pb-1">
          <p className="text-[10px] font-medium uppercase tracking-wide text-zinc-500">Direct messages</p>
          <button type="button" onClick={() => setFinding(true)} className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100" aria-label="New message: find a trader" title="New message">
            <Plus size={13} aria-hidden="true" />
          </button>
        </div>
        {directMessages.length === 0 ? (
          <button type="button" onClick={() => setFinding(true)} className="px-2 text-left text-[11px] text-brand-300 hover:underline">Find a trader to message</button>
        ) : (
          <ul className="space-y-0.5">{directMessages.map(channelButton)}</ul>
        )}
      </nav>

      <section className="flex min-h-0 min-w-0 flex-col" aria-label={channel ? `Conversation in ${channel.name}` : "Conversation"}>
        <header className="flex items-center gap-3 border-b border-zinc-800 px-4 py-2.5">
          <div className="min-w-0 lg:hidden">
            <select
              className="h-8 max-w-full rounded-md border border-zinc-700 bg-zinc-950 px-2 text-xs text-zinc-100"
              value={channelId ?? ""}
              onChange={(event) => setChannelId(event.target.value)}
              aria-label="Channel"
            >
              {channels?.map((item) => <option key={item.id} value={item.id}>{item.kind === "dm" ? "@" : "#"}{item.name}</option>)}
            </select>
            {/* The other person's online status, shown in the wide header on larger screens. */}
            {channel?.kind === "dm" && channel.otherPresence && (
              <p className="mt-0.5 flex items-center gap-1.5 text-[10px] text-zinc-500"><PresenceDot presence={channel.otherPresence} /> {presenceLabel(channel.otherPresence)}</p>
            )}
          </div>
          <div className="hidden min-w-0 lg:block">
            <h2 className="text-[13px] font-semibold text-zinc-100">{channel ? `${channel.kind === "dm" ? "@" : "#"}${channel.name}` : ""}</h2>
            {channel?.kind === "dm" ? (
              channel.otherPresence && (
                <p className="flex items-center gap-1.5 text-[11px] text-zinc-500"><PresenceDot presence={channel.otherPresence} /> {presenceLabel(channel.otherPresence)}</p>
              )
            ) : (
              channel?.topic && <p className="truncate text-[11px] text-zinc-500">{channel.topic}</p>
            )}
          </div>
          <span className="ml-auto flex items-center gap-1 lg:hidden">
            <button type="button" onClick={() => setPeopleOpen(true)} className="flex items-center gap-1 rounded px-1.5 py-1 text-[10px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100" aria-label={me.isModerator ? "People: requests, connections and reports" : "People: requests and connections"}>
              <Contact size={13} aria-hidden="true" /> People
            </button>
            <button type="button" onClick={() => setFinding(true)} className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100" aria-label="New message: find a trader"><Plus size={14} aria-hidden="true" /></button>
            <button type="button" onClick={() => setEditingProfile(true)} className="flex items-center gap-1 rounded px-1.5 py-1 text-[10px] text-zinc-500 hover:bg-zinc-800 hover:text-zinc-100" aria-label="Edit your profile"><Users size={12} aria-hidden="true" /> @{me.username}</button>
          </span>
        </header>

        {feed.pinned.length > 0 && (
          <ul className="space-y-1 border-b border-zinc-800 bg-zinc-950/60 px-4 py-2" aria-label="Pinned messages">
            {feed.pinned.map((message) => (
              <li key={message.id} className="flex items-start gap-2 text-[12px]">
                <Pin size={12} className="mt-0.5 shrink-0 text-brand-300" aria-hidden="true" />
                <span className="min-w-0 flex-1"><span className="text-zinc-400">@{message.author.username}: </span><span className="line-clamp-2 whitespace-pre-wrap text-zinc-200">{message.body}</span></span>
                {me.isModerator && <button type="button" onClick={() => void togglePin(message.id, false)} className="shrink-0 text-[10px] text-zinc-500 hover:text-zinc-200">Unpin</button>}
              </li>
            ))}
          </ul>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto py-2" aria-live="polite" aria-relevant="additions">
          {feed.hasOlder && feed.messages.length >= 50 && (
            <div className="py-2 text-center"><button type="button" onClick={() => void feed.loadOlder()} className="text-[11px] text-brand-300 hover:underline">Load earlier messages</button></div>
          )}
          {feed.loading && <div className="mx-4 h-24 animate-pulse rounded bg-zinc-900/60" />}
          {!feed.loading && feed.messages.length === 0 && (
            <p className="px-4 py-12 text-center text-[12px] text-zinc-500">
              {channel?.kind === "dm" ? "Say hello. Messages here are only between the two of you." : "No messages yet. Start the conversation."}
            </p>
          )}
          {feed.messages.map((message, index) => {
            const previous = feed.messages[index - 1];
            const newDay = !previous || dayLabel(previous.createdAt) !== dayLabel(message.createdAt);
            const grouped = !newDay && previous && !previous.deleted && previous.author.username === message.author.username && !message.replyTo &&
              Date.parse(message.createdAt) - Date.parse(previous.createdAt) < GROUP_WINDOW_MS;
            return (
              <div key={message.id}>
                {newDay && (
                  <p className="my-2 flex items-center gap-3 px-4 text-[10px] text-zinc-500">
                    <span className="h-px flex-1 bg-zinc-800" />{dayLabel(message.createdAt)}<span className="h-px flex-1 bg-zinc-800" />
                  </p>
                )}
                <MessageItem
                  message={message}
                  grouped={Boolean(grouped)}
                  replyPreview={message.replyTo ? byId.get(message.replyTo) ?? null : null}
                  canModerate={me.isModerator}
                  pinned={feed.pinned.some((item) => item.id === message.id)}
                  onTogglePin={me.isModerator && channel?.kind === "public" ? () => void togglePin(message.id, !feed.pinned.some((item) => item.id === message.id)) : undefined}
                  onReply={() => setReplyTo(message)}
                  onOpenProfile={setProfileOf}
                  onReport={() => setReporting({ kind: "message", message })}
                  onEdit={async (body) => {
                    await communityApi.messageAction(message.id, { action: "edit", body });
                    feed.setMessages((current) => current.map((item) => (item.id === message.id ? { ...item, body, editedAt: new Date().toISOString() } : item)));
                  }}
                  onDelete={async () => {
                    if (!(await confirm({ title: "Delete this message?", body: "It is removed for everyone. This cannot be undone.", confirmLabel: "Delete", tone: "danger" }))) return;
                    void communityApi.messageAction(message.id, { action: "delete" }).then(() =>
                      feed.setMessages((current) => current.filter((item) => item.id !== message.id)),
                    );
                  }}
                  onCopy={async () => {
                    try {
                      await communityApi.messageAction(message.id, { action: "copy" });
                      setNotice("Copied to My strategies. Test it before running it.");
                    } catch (cause) {
                      setNotice(cause instanceof Error ? cause.message : "The strategy could not be copied.");
                    }
                  }}
                />
              </div>
            );
          })}
          <div ref={bottom} />
        </div>

        {notice && (
          <p className="flex items-center justify-between border-t border-zinc-800 px-4 py-1.5 text-[11px] text-zinc-300" role="status">
            {notice}
            <button type="button" onClick={() => setNotice("")} className="text-zinc-500 hover:text-zinc-200">Dismiss</button>
          </p>
        )}
        {feed.error && <p className="px-4 pb-1 text-[11px] text-rose-300">{feed.error}</p>}
        <Composer
          disabled={composerBlocked}
          placeholder={channel ? `Message ${channel.kind === "dm" ? "@" : "#"}${channel.name}` : "Message"}
          replyTo={replyTo}
          onCancelReply={() => setReplyTo(null)}
          onSend={async (input) => {
            if (!channelId) return;
            await communityApi.post(channelId, { ...input, replyTo: replyTo?.id ?? null });
            setReplyTo(null);
            await feed.refresh();
          }}
        />
      </section>

      <div className="hidden overflow-y-auto border-l border-zinc-800 lg:block">
        <SidePanel isModerator={me.isModerator} onOpenProfile={setProfileOf} />
      </div>

      {peopleOpen && (
        <Dialog open onOpenChange={(open) => !open && setPeopleOpen(false)}>
          <DialogContent className="max-h-[85svh] max-w-100 overflow-y-auto p-0" closeClassName="mt-3 mr-3 sm:mt-3 sm:mr-3">
            <DialogHeader className="px-4 pt-4">
              <DialogTitle className="text-sm font-semibold">People</DialogTitle>
              <DialogDescription className="text-[11px] text-zinc-400">Connection requests and your connections{me.isModerator ? ", and open reports" : ""}.</DialogDescription>
            </DialogHeader>
            <SidePanel isModerator={me.isModerator} onOpenProfile={(username) => { setPeopleOpen(false); setProfileOf(username); }} />
          </DialogContent>
        </Dialog>
      )}

      {profileOf && (
        <ProfileDialog
          username={profileOf}
          onClose={() => setProfileOf(null)}
          onOpenChannel={(id) => {
            setChannelId(id);
            void loadChannels();
          }}
        />
      )}
      {reporting && <ReportDialog target={reporting} onClose={() => setReporting(null)} />}
      {editingProfile && (
        <EditProfileDialog
          me={me}
          onClose={() => setEditingProfile(false)}
          onSaved={(updated) => {
            const previous = me.username;
            setMe(updated);
            // Messages already on screen show the author's name as it was; update yours.
            feed.setMessages((current) =>
              current.map((message) =>
                message.mine || message.author.username === previous
                  ? { ...message, author: { username: updated.username ?? message.author.username, displayName: updated.displayName } }
                  : message,
              ),
            );
          }}
        />
      )}
      {finding && (
        <FindTraderDialog
          onClose={() => setFinding(false)}
          onOpenProfile={setProfileOf}
          onOpenChannel={(id) => {
            setChannelId(id);
            setReplyTo(null);
            void loadChannels();
          }}
        />
      )}
    </div>
  );
}

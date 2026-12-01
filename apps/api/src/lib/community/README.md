# Community

Channels by market, direct messages between connected traders, mentions,
shared strategies, and the safety tools around them. Switched on with
`NEXT_PUBLIC_COMMUNITY_ENABLED=true`.

| File | Purpose |
|---|---|
| `store.ts` | Profiles, channels, messages, connections, blocks, reports, moderation, copying shared strategies. |
| `packages/shared/src/community/rules.mjs` | Pure rules: usernames, mentions, link detection, message limits. |
| `apps/web/src/lib/server/community-flows.ts` | The API flows behind `/api/community/*`. |
| `apps/web/src/lib/client/use-channel-feed.ts` | Polling every 3 s while visible; the only code a realtime service would replace. |
| `apps/web/src/components/community/` | The page: channels, conversation, composer, profiles, people and reports. |

## Rules enforced on the server

- A username (3–20 characters, permanent, reserved words refused) is needed to post or connect.
- Direct messages only between **connected** traders, and never across a block in either direction.
- A block hides the blocked person's messages, removes the connection and stops mentions.
- `#announcements` is read-only except for admins.
- At most 8 posts a minute per user; accounts younger than 24 hours cannot post links.
- Mentions notify only people who can see the message (category `community_digest`).
- Shared strategies are a **frozen copy** of the rules and of the latest test of those
  exact rules on this platform, so a later edit cannot change what was shared or its results.
  Copying one creates a normal saved strategy, which must be tested before it can trade.
- Reports go to admins, who can dismiss, delete the message, mute the author for 24 hours or ban
  them from posting. Every decision is written to `moderation_actions`.

Admins (role `admin`) act as moderators everywhere.

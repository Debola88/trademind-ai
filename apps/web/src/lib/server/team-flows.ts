import type { AuthUser } from "@trademind/api/lib/auth";
import { getEntitlements } from "@trademind/api/lib/entitlements";
import { acceptInvite, inviteInfo, inviteMember, leaveTeam, membershipOf, ownerTeam, removeFromTeam, TeamError } from "@trademind/api/lib/team/store";
import type { FlowResult } from "./account-flows";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const failure = (error: unknown): FlowResult | null => (error instanceof TeamError ? { status: error.status, body: { error: error.message } } : null);

/** The team the person runs (with its seat limit) and the team they belong to. */
export async function teamFlow(user: AuthUser): Promise<FlowResult> {
  const seats = getEntitlements(user).limits.teamSeats;
  const [members, membership] = await Promise.all([ownerTeam(user.id), membershipOf(user.id)]);
  return { status: 200, body: { seats, members, membership } };
}

export async function inviteFlow(user: AuthUser, body: unknown): Promise<FlowResult> {
  const seats = getEntitlements(user).limits.teamSeats;
  try {
    const { token, email } = await inviteMember({ id: user.id, email: user.email }, (body as { email?: unknown } | null)?.email, seats);
    return { status: 200, body: { email, path: `/team/join?token=${token}` } };
  } catch (error) {
    const known = failure(error);
    if (known) return known;
    throw error;
  }
}

export async function removeMemberFlow(user: AuthUser, id: string | null): Promise<FlowResult> {
  if (!id || !UUID.test(id)) return { status: 400, body: { error: "Choose a team member." } };
  try {
    await removeFromTeam(user.id, id);
    return { status: 200, body: { success: true } };
  } catch (error) {
    const known = failure(error);
    if (known) return known;
    throw error;
  }
}

export async function leaveFlow(user: AuthUser): Promise<FlowResult> {
  try {
    await leaveTeam(user.id);
    return { status: 200, body: { success: true } };
  } catch (error) {
    const known = failure(error);
    if (known) return known;
    throw error;
  }
}

export async function inviteInfoFlow(token: string | null): Promise<FlowResult> {
  const info = token ? await inviteInfo(token) : null;
  return info ? { status: 200, body: info } : { status: 404, body: { error: "This invite link is not valid. Ask for a new one." } };
}

export async function acceptFlow(user: AuthUser, body: unknown): Promise<FlowResult> {
  const token = (body as { token?: unknown } | null)?.token;
  if (typeof token !== "string") return { status: 400, body: { error: "This invite link is not valid." } };
  try {
    return { status: 200, body: await acceptInvite({ id: user.id, email: user.email }, token) };
  } catch (error) {
    const known = failure(error);
    if (known) return known;
    throw error;
  }
}

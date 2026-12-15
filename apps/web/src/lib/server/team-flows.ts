import type { AuthUser } from "@trademind/api/lib/auth";
import { billingConfig } from "@trademind/api/lib/billing/config";
import { seatProviders } from "@trademind/api/lib/billing/store";
import { acceptInvite, inviteInfo, inviteMember, leaveTeam, membershipOf, ownerTeam, reconcileTeam, removeFromTeam, seatAllowance, TeamError } from "@trademind/api/lib/team/store";
import type { FlowResult } from "./account-flows";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const failure = (error: unknown): FlowResult | null => (error instanceof TeamError ? { status: error.status, body: { error: error.message } } : null);

/** The team the person runs (with its seat limit) and the team they belong to. */
export async function teamFlow(user: AuthUser): Promise<FlowResult> {
  // Seats that lapsed take effect now, before the list is read.
  await reconcileTeam(user.id);
  const [allowance, members, membership, providers] = await Promise.all([seatAllowance(user.id), ownerTeam(user.id), membershipOf(user.id), seatProviders(user.id)]);
  const config = billingConfig();
  // Only someone with Pro of their own, who is not a member elsewhere, can buy seats.
  const mayBuy = user.plan === "pro" && !membership;
  const buy = { stripe: mayBuy && Boolean(config.stripe?.seatPriceId), paystack: mayBuy && Boolean(config.paystack?.seatPlanCode && config.paystack.seatAmount) };
  return { status: 200, body: { seats: allowance.total, included: allowance.included, purchased: allowance.purchased, paidFor: allowance.paidFor, idleSeats: allowance.paidFor > 0 && !allowance.ownerPro, providers, buy, members, membership } };
}

export async function inviteFlow(user: AuthUser, body: unknown): Promise<FlowResult> {
  try {
    const { total: seats } = await seatAllowance(user.id);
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

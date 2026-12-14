import type { AuthUser } from "@trademind/api/lib/auth";
import { getAccountCaps, saveAccountCaps } from "@trademind/api/lib/execution/account-caps";
import { parseAccountCaps, type AccountCaps } from "@trademind/shared/execution/account-caps";
import type { FlowResult } from "./account-flows";

type Deps = { get: (userId: string) => Promise<AccountCaps>; save: (userId: string, caps: AccountCaps) => Promise<void> };
const real: Deps = { get: getAccountCaps, save: saveAccountCaps };

export async function getCapsFlow(user: AuthUser, deps: Deps = real): Promise<FlowResult> {
  return { status: 200, body: { caps: await deps.get(user.id) } };
}

export async function saveCapsFlow(user: AuthUser, body: unknown, deps: Deps = real): Promise<FlowResult> {
  const parsed = parseAccountCaps(body);
  if (!parsed.caps) return { status: 400, body: { error: parsed.error } };
  const caps = parsed.caps;
  await deps.save(user.id, caps);
  return { status: 200, body: { caps } };
}

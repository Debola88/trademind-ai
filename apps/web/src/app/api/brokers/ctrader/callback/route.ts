import { NextResponse, type NextRequest } from "next/server";
import { exchangeCode, verifyState } from "@trademind/api/lib/brokers/ctrader-oauth";
import { saveConnection } from "@trademind/api/lib/brokers/connections-store";
import { getBroker } from "@trademind/api/lib/brokers/registry";
import { resolveSymbolMap } from "@trademind/api/lib/brokers/resolve";
import { requireUser } from "../../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const back = (request: NextRequest, query: string) => NextResponse.redirect(new URL(`/settings?${query}#connections`, request.url));

/**
 * cTrader redirects here after the user approves. Every cTrader account of
 * the chosen type (practice or live) is saved as a connection.
 */
export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const verified = state ? verifyState(state, auth.user.id) : null;
  if (!code || !verified) return back(request, "broker_error=ctrader_denied");

  const adapter = getBroker("ctrader")!;
  try {
    const tokens = await exchangeCode(code);
    const credentials = { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken };
    const accounts = await adapter.listAccounts(credentials, verified.environment, fetch);
    if (accounts.length === 0) return back(request, "broker_error=ctrader_no_accounts");
    for (const account of accounts) {
      const connection = { environment: verified.environment, accountId: account.id, credentials, fetch };
      // The price checks share the request's time across the accounts.
      const symbolMap = await resolveSymbolMap(adapter, connection, { budgetMs: Math.floor(40_000 / accounts.length) });
      await saveConnection({
        userId: auth.user.id,
        broker: "ctrader",
        environment: verified.environment,
        accountId: account.id,
        label: account.label,
        currency: account.currency,
        credentials,
        symbolMap,
      });
    }
    return back(request, `broker_connected=ctrader&accounts=${accounts.length}`);
  } catch (error) {
    console.error("cTrader connection failed.", error);
    return back(request, "broker_error=ctrader_failed");
  }
}

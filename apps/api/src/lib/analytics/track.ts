// Records a behaviour event, only for users who opted in. Never throws: a
// failure to record analytics must not break what the user was doing.

import type { PoolClient } from "pg";
import { EVENT_NAMES, type EventName } from "@trademind/shared/analytics/events";
import { getPool } from "../market-data-store";

type Db = Pick<PoolClient, "query">;

export async function track(userId: string, event: EventName, props: Record<string, unknown> = {}, database?: Db) {
  if (!(EVENT_NAMES as readonly string[]).includes(event)) return false;
  try {
    const db = database ?? getPool();
    // One statement: the insert only happens when the latest analytics consent is a yes.
    const result = await db.query(
      `INSERT INTO user_events (user_id, event, props)
       SELECT $1, $2, $3::jsonb
        WHERE (SELECT granted FROM consent_records
                WHERE user_id = $1 AND kind = 'behaviour_analytics'
                ORDER BY created_at DESC, id DESC LIMIT 1) IS TRUE`,
      [userId, event, JSON.stringify(props).slice(0, 4000)],
    );
    return (result.rowCount ?? 0) > 0;
  } catch (error) {
    console.warn("Analytics event was not recorded.", error);
    return false;
  }
}

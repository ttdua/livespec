import { ok, type Clock } from "@livespec/contracts";
import type { MainSessionOf, ReviewedShaping, ReviewedShapings } from "@livespec/requests";
import type { SessionRepository } from "@livespec/session-pool/server";
import type { ShapingsServiceDeps } from "@livespec/shapings";
import {
  approveInUnit,
  requestChangesInUnit,
  shapingVersionInUnit,
} from "@livespec/shapings/review";
import { transact } from "@livespec/store";
import type { AppUnit } from "./shapings-adapters.ts";
import type { AppDatabase, Store } from "./tokens.ts";

/** The Shapings decided through `unit`, with the `limit` of active Shapings read before it. */
function boundTo(
  shapings: ShapingsServiceDeps<AppDatabase>,
  unit: AppUnit,
  limit: number,
): ReviewedShaping {
  return {
    version: (id) => shapingVersionInUnit(shapings, unit, id),
    approve: async (req) => {
      const approved = await approveInUnit(shapings, unit, { ...req, limit });
      return approved.ok ? ok(undefined) : approved;
    },
    requestChanges: async (req) => {
      const requested = await requestChangesInUnit(shapings, unit, { ...req, limit });
      return requested.ok ? ok(undefined) : requested;
    },
  };
}

/**
 * Decides Shapings in one transaction of the app database. The limit is read before the
 * transaction opens, because the store has one connection.
 */
export function reviewedShapingsOf(deps: {
  store: Store;
  clock: Clock;
  shapings: ShapingsServiceDeps<AppDatabase>;
}): ReviewedShapings {
  const { store, clock, shapings } = deps;
  return {
    transact: async (work) => {
      const limit = await shapings.limit.max();
      return transact(store, clock, (unit: AppUnit) => work(unit, boundTo(shapings, unit, limit)));
    },
  };
}

/** The newest session of role `shaping`, also a failed one; none when it is closed. */
export function shapingSessionOf(
  sessions: Pick<SessionRepository, "listBySubject">,
): Pick<MainSessionOf, "ofShaping"> {
  return {
    ofShaping: async (shapingId) => {
      const stored = await sessions.listBySubject({ kind: "shaping", id: shapingId });
      const newest = stored.findLast((s) => s.role === "shaping");
      return newest?.state === "closed" ? undefined : newest?.id;
    },
  };
}

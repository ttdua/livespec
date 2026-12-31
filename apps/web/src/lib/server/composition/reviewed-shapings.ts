import { ok, type Clock } from "@livespec/contracts";
import type { MainSessionOf, ReviewedShaping, ReviewedShapings } from "@livespec/requests";
import type { RoleHolders, SessionPoolDeps } from "@livespec/session-pool/server";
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
      if (approved.ok) return { kind: "approved" };
      return approved.error.code === "names-changed"
        ? { kind: "names-changed" }
        : { kind: "refused", error: approved.error };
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

/** The holder of the role `shaping`, in whatever state it is; none unless the Shaping is active. */
export function shapingSessionOf(
  holders: Pick<RoleHolders, "ofSubject">,
  openWork: SessionPoolDeps["openWork"],
): Pick<MainSessionOf, "ofShaping"> {
  return {
    ofShaping: async (shapingId) => {
      const holder = await holders.ofSubject({ kind: "shaping", id: shapingId });
      return holder !== undefined && (await openWork(holder)) ? holder.id : undefined;
    },
  };
}

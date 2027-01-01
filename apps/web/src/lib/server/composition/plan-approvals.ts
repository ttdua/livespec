import { sqliteChangeRepositories } from "@livespec/changes";
import type { Clock, IdGenerator } from "@livespec/contracts";
import { draftInUnit, livingInUnit, previewInUnit } from "@livespec/durable-docs";
import { sqliteRepository as sqlitePacksRepository } from "@livespec/packs";
import { verifyRunsInUnit } from "@livespec/repo-git";
import type { PlanApprovals } from "@livespec/requests";
import {
  baseRunsOf,
  preparePlanApprovalInUnit,
  sqliteUnitRepositories,
  type PlanApprovalReads,
} from "@livespec/units";
import { packFlowReadsOf } from "./changes-adapters.ts";
import type { AppUnit } from "./shapings-adapters.ts";
import type { Store } from "./tokens.ts";
import { verifyListingsOf } from "./unit-verify-runs.ts";
import { changeFactsOf, changeSpecOf, planLimitsOf } from "./units-adapters.ts";

export type PlanApprovalsDeps = Readonly<{
  clock: Clock;
  ids: IdGenerator;
  knownSecrets: () => readonly string[];
}>;

/** What an approval is checked against, every read through `unit`. */
function readsIn(deps: PlanApprovalsDeps, unit: AppUnit): PlanApprovalReads {
  const db: Store = unit.trx;
  const changes = sqliteChangeRepositories(db);
  const packs = sqlitePacksRepository(db);
  const facts = changeFactsOf(changes, packFlowReadsOf(packs));
  const limits = planLimitsOf(changes, packs);
  const docs = changeSpecOf(changes, {
    delta: async (id) => {
      const change = await changes.get(id);
      if (change === undefined) return [];
      return (await draftInUnit(unit, change.projectId, id))?.ops ?? [];
    },
    living: (p) => livingInUnit(unit, p),
    preview: (p, c) => previewInUnit(unit, p, c),
  });
  return {
    change: (id) => facts.get(id),
    spec: (id) => docs.of(id),
    limits: (id) => limits.of(id),
    runs: (changeId, units) =>
      baseRunsOf(
        {
          verify: {
            list: async (id) =>
              verifyListingsOf(await verifyRunsInUnit(unit, id), units, deps.knownSecrets()),
          },
        },
        changeId,
      ),
  };
}

/** The approval of a Plan gate, reading and writing only through `unit`. */
export function planApprovalsIn(deps: PlanApprovalsDeps, unit: AppUnit): PlanApprovals {
  return {
    prepare: (query) =>
      preparePlanApprovalInUnit(
        { repos: sqliteUnitRepositories, ids: deps.ids, clock: deps.clock },
        unit,
        readsIn(deps, unit),
        query,
      ),
  };
}

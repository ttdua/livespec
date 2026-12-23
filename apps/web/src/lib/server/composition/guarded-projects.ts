import { createChangeHolderSource, sqliteChangeRepositories } from "@livespec/changes";
import type { ChangeRepository, ChangeUnit } from "@livespec/changes";
import type { Clock, DomainEvent } from "@livespec/contracts";
import {
  createWorkflowPackGuard,
  sqliteRepository as sqlitePacksRepository,
  type HolderSource,
  type PacksTables,
} from "@livespec/packs";
import type { GuardedProjectUnits, ProjectGuards } from "@livespec/projects";
import {
  createShapingHolderSource,
  sqliteShapingRepositories,
  type ShapingRepository,
  type ShapingUnit,
} from "@livespec/shapings";
import { transact, type UnitOfWork } from "@livespec/store";
import type { AppUnit } from "./shapings-adapters.ts";
import type { Store } from "./tokens.ts";

/** Every source of work that holds a project: changes, Shapings, then `extra`. */
export function holderSourcesOf(
  repos: { changes: ChangeRepository; shapings: ShapingRepository },
  extra: readonly HolderSource[],
): readonly HolderSource[] {
  return [
    createChangeHolderSource(repos.changes),
    createShapingHolderSource(repos.shapings),
    ...extra,
  ];
}

const changesIn = (unit: ChangeUnit) => sqliteChangeRepositories(unit.trx);
const shapingsIn = (unit: ShapingUnit) => sqliteShapingRepositories(unit.trx);
const packsIn = (unit: UnitOfWork<PacksTables, DomainEvent>) => sqlitePacksRepository(unit.trx);

function guardsIn(unit: AppUnit, extraSources: readonly HolderSource[]): ProjectGuards {
  const sources = holderSourcesOf(
    { changes: changesIn(unit), shapings: shapingsIn(unit) },
    extraSources,
  );
  return {
    holders: async (id) => (await Promise.all(sources.map((s) => s.holders(id)))).flat(),
    pack: createWorkflowPackGuard({ repo: packsIn(unit), sources }),
  };
}

/** Project units as one transaction of the app database; `extraSources` must not query the store. */
export function guardedProjectUnitsOf(deps: {
  store: Store;
  clock: Clock;
  extraSources: readonly HolderSource[];
}): GuardedProjectUnits {
  return {
    transact: (work) =>
      transact(deps.store, deps.clock, (uow: AppUnit) =>
        work(uow, guardsIn(uow, deps.extraSources)),
      ),
  };
}

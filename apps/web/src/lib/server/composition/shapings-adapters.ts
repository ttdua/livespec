import {
  appendContextInUnit,
  createInUnit,
  stagesInUnit,
  type ChangesServiceDeps,
  type ChangeUnit,
} from "@livespec/changes";
import { idOf, ok, type DomainEvent } from "@livespec/contracts";
import type { ProjectForge } from "@livespec/mcp";
import type { PacksService } from "@livespec/packs";
import type { AppSettingsService } from "@livespec/projects";
import type {
  ChangeCreator,
  PackPins,
  ShapingForge,
  ShapingLimit,
  ShapingReviews,
  ShapingSignals,
} from "@livespec/shapings";
import type { UnitOfWork } from "@livespec/store";
import type { AppDatabase } from "./tokens.ts";

export type AppUnit = UnitOfWork<AppDatabase, DomainEvent>;

/** The pin the packs service resolves for the project. */
export function packPinsOf(packs: Pick<PacksService, "resolvePin">): PackPins {
  return {
    pin: async (projectId) => {
      const pin = await packs.resolvePin(projectId);
      return pin.ok
        ? ok({ packId: pin.value.packId, versionId: pin.value.versionId, number: pin.value.number })
        : pin;
    },
  };
}

/** Creates and amends changes inside the Shaping's unit, acting for the approving user. */
export function changeCreatorOf(deps: ChangesServiceDeps): ChangeCreator<AppUnit> {
  return {
    stages: (unit: ChangeUnit, projectId, ids) => stagesInUnit(deps, unit, projectId, ids),
    create: async (unit: ChangeUnit, req) => {
      const created = await createInUnit(
        deps,
        unit,
        {
          projectId: req.projectId,
          base: req.base,
          priority: req.priority,
          dependsOn: req.dependsOn,
          shapingId: req.shapingId,
          context: req.context,
          key: req.key,
        },
        "user",
      );
      return created.ok ? ok({ id: created.value.id, name: created.value.name }) : created;
    },
    appendNote: async (unit: ChangeUnit, changeId, note) => {
      const appended = await appendContextInUnit(deps, unit, changeId, note, "user");
      return appended.ok ? ok(undefined) : appended;
    },
  };
}

export function shapingLimitOf(settings: Pick<AppSettingsService, "get">): ShapingLimit {
  return { max: async () => (await settings.get()).value.limits.shapingSessions };
}

export function shapingForgeOf(projectForge: ProjectForge): ShapingForge {
  return { forProject: (projectId) => projectForge.forProject(projectId) };
}

/** Answers a deterministic request id per key and stores nothing: idempotent, nothing to roll back. */
export const statelessShapingReviews: ShapingReviews<AppUnit> = {
  open: async (_unit, req) => ok(idOf("request", req.key)),
};

export const noShapingSignals: ShapingSignals = {
  pending: async () => new Set(),
};

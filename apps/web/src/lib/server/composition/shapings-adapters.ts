import {
  appendContextInUnit,
  createInUnit,
  stagesInUnit,
  type ChangesServiceDeps,
  type ChangeUnit,
} from "@livespec/changes";
import { domainError, err, ok, type DomainEvent, type Logger } from "@livespec/contracts";
import type { ProjectForge } from "@livespec/mcp";
import type { PacksService } from "@livespec/packs";
import type { AppSettingsService } from "@livespec/projects";
import type { Reference } from "@livespec/references";
import { openInUnit, withdrawInUnit, type InUnitDeps, type NewRequest } from "@livespec/requests";
import type {
  ChangeCreator,
  PackPins,
  ShapingForge,
  ShapingLimit,
  ShapingReviews,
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

/** The Shaping review as a request: it cites only the Shaping, and so does every briefing claim. */
function reviewRequestOf(req: Parameters<ShapingReviews<AppUnit>["open"]>[1]): NewRequest {
  const { projectId, shapingId, version, content, key } = req;
  const evidence: readonly Reference[] = [{ kind: "shaping", id: shapingId, version }];
  return {
    projectId,
    kind: "shaping-review",
    subject: { kind: "shaping", shapingId },
    content: {
      ask: content.ask,
      whyNow: content.whyNow,
      evidence,
      briefing: content.briefing.map((text) => ({ text, evidence })),
      ifNotAnswered: { blocking: true, onLater: "The Shaping stays in review" },
    },
    key,
  };
}

/** Stores and withdraws the Shaping review request inside the Shaping's unit. */
export function shapingReviewsOf(requests: InUnitDeps, logger: Logger): ShapingReviews<AppUnit> {
  return {
    open: async (unit, req) => {
      const opened = await openInUnit(requests, unit, reviewRequestOf(req));
      if (opened.ok) return ok(opened.value.id);
      const { code } = opened.error;
      logger.warn("shaping review request refused", { shapingId: req.shapingId, code });
      return err(domainError("unavailable", `the review request was refused: ${code}`));
    },
    withdraw: (unit, requestId, reason) => withdrawInUnit(requests, unit, requestId, reason),
  };
}

import type { ChangeId, ModelRef } from "@livespec/contracts";
import { builderModel } from "../domain/builder-model.ts";
import type { LoopUnit } from "../domain/facts.ts";
import { isBuilt } from "../domain/finish-result.ts";
import { readRepo } from "./build-store.ts";
import type { FixLoopServiceDeps } from "./deps.ts";

/** The main session's model for an inline unit, else that of its latest implementer. */
export async function unitModel(
  deps: FixLoopServiceDeps,
  changeId: ChangeId,
  unit: LoopUnit,
): Promise<ModelRef | undefined> {
  if (unit.buildMode === "inline") return deps.sessions.mainModel(changeId);
  const attempts = await readRepo(deps).attemptsOfUnit(unit.id);
  for (const taskId of new Set(attempts.map((a) => a.taskId).toReversed())) {
    const sessions = await deps.sessions.ofTask(changeId, taskId);
    const model = sessions.findLast((s) => s.model !== undefined)?.model;
    if (model !== undefined) return model;
  }
  return undefined;
}

/** The model that built most of the change's built units. */
export async function changeModel(
  deps: FixLoopServiceDeps,
  changeId: ChangeId,
  units: readonly LoopUnit[],
): Promise<ModelRef | undefined> {
  const built = units.filter((u) => !u.dropped && isBuilt(u));
  const models = await Promise.all(
    built.map(async (u) => ({
      position: u.position,
      model: await unitModel(deps, changeId, u),
    })),
  );
  return builderModel(models.flatMap((m) => (m.model ? [{ ...m, model: m.model }] : [])));
}

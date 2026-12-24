import { ok, type ChangeId, type UnitId } from "@livespec/contracts";
import { decideEpisodeEnd } from "../domain/stuck.ts";
import { readRepo, type UnitsServiceDeps } from "./deps.ts";
import { errorNameOf } from "./error-name.ts";
import { plainDecision, runPlain } from "./run-command.ts";
import { statusFacts, statusIn } from "./stuck-requests.ts";

/** The units that hold a Stuck request; none for a change that is not started. */
async function askedUnits(deps: UnitsServiceDeps, changeId: ChangeId): Promise<readonly UnitId[]> {
  const units = await readRepo(deps).units(changeId);
  const asked = units.filter((u) => u.stuckRequestId !== undefined).map((u) => u.id);
  if (asked.length === 0) return [];
  return (await deps.changes.get(changeId))?.stage === "started" ? asked : [];
}

async function endStuckEpisode(
  deps: UnitsServiceDeps,
  changeId: ChangeId,
  unitId: UnitId,
): Promise<void> {
  await runPlain(deps, changeId, {
    name: "endStuckEpisode",
    gather: async () => ok(await statusFacts(deps, changeId)),
    decide: (state, facts) => {
      const unit = state.units.find((u) => u.id === unitId);
      const status = statusIn(state, facts, unitId);
      return plainDecision(decideEpisodeEnd(state.plan, unit, status));
    },
  });
}

function warnNotChecked(
  deps: UnitsServiceDeps,
  error: unknown,
  ids: { changeId: ChangeId; unitId?: UnitId },
): void {
  deps.logger.warn("units stuck episode not checked", {
    ...ids,
    code: "episode-check-failed",
    errorName: errorNameOf(error),
  });
}

/**
 * Ends the stuck episodes that are over among the units of a started change, each unit on its own.
 * Returns the number of failures, each already logged; never rejects.
 */
export async function endStuckEpisodes(
  deps: UnitsServiceDeps,
  changeId: ChangeId,
): Promise<number> {
  let asked: readonly UnitId[];
  try {
    asked = await askedUnits(deps, changeId);
  } catch (error) {
    warnNotChecked(deps, error, { changeId });
    return 1;
  }
  let failed = 0;
  for (const unitId of asked) {
    try {
      await endStuckEpisode(deps, changeId, unitId);
    } catch (error) {
      warnNotChecked(deps, error, { changeId, unitId });
      failed += 1;
    }
  }
  return failed;
}

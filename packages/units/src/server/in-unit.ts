import type { ChangeId } from "@livespec/contracts";
import { unitRepo, type UnitsServiceDeps, type UnitsUnit } from "./deps.ts";

/** The revision of the change's plan as the caller's unit of work sees it; none without a plan. */
export async function planRevisionInUnit(
  deps: Pick<UnitsServiceDeps, "repos">,
  unit: UnitsUnit,
  changeId: ChangeId,
): Promise<number | undefined> {
  return (await unitRepo(deps, unit).plan(changeId))?.revision;
}

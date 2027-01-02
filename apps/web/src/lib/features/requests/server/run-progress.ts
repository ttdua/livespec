import type { RequestView } from "@livespec/requests";
import type { UnitsService } from "@livespec/units";
import { isAnswerable, runProgress } from "../domain.ts";

/** The part of a request's live version besides its content; `""` for a request without one. */
export type RequestProgress = (r: RequestView) => Promise<string>;

/** The base runs of an answerable Plan gate. */
export const runProgressOf =
  (units: Pick<UnitsService, "listUnits">): RequestProgress =>
  async (r) => {
    if (r.kind !== "plan-gate" || r.subject.kind !== "change" || !isAnswerable(r)) return "";
    return runProgress(await units.listUnits(r.subject.changeId));
  };

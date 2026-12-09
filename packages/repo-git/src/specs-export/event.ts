import type { Clock, EventOf, IdGenerator } from "@livespec/contracts";
import type { SpecsExportTarget } from "./specs-export.ts";

export function specsExported(
  ids: IdGenerator,
  clock: Clock,
  target: SpecsExportTarget,
  sha: string,
): EventOf<"specs.exported"> {
  return {
    id: ids.next("event"),
    type: "specs.exported",
    occurredAt: clock.now(),
    projectId: target.projectId,
    payload: { changeId: target.changeId, sha },
  };
}

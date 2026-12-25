import type { Change } from "@livespec/changes";
import type { PinnedFlow } from "@livespec/packs";
import { phaseLabel } from "#lib/shared/domain/phase-label.ts";
import type { ExpectedPhase } from "./types.ts";

/**
 * The phases of the pinned flow after the current one; none for a change that is not running, a
 * flow that could not be read, or a phase the flow does not have.
 */
export function expectedPhases(
  flow: PinnedFlow | undefined,
  change: Pick<Change, "state">,
): readonly ExpectedPhase[] {
  const { state } = change;
  if (flow === undefined || state.stage !== "started") return [];
  const at = flow.phaseIds.indexOf(state.phase.phaseId);
  if (at === -1) return [];
  return flow.phaseIds.slice(at + 1).map((phaseId) => ({ phaseId, label: phaseLabel(phaseId) }));
}

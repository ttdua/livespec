import type { DefineGateConditions } from "@livespec/requests";
import type { GateStatus, PhaseExitCheck } from "@livespec/changes";
import type { ChangeId } from "@livespec/contracts";

export type FixtureGates = GateStatus & { approve(changeId: ChangeId): void; clear(): void };

/** Approves every phase of the changes added with `approve`; everything else goes to `fallback`. */
export function createFixtureGates(fallback: () => Promise<GateStatus>): FixtureGates {
  const approved = new Set<ChangeId>();
  return {
    approve: (changeId) => void approved.add(changeId),
    clear: () => approved.clear(),
    approved: async (changeId, phaseId, iteration) =>
      approved.has(changeId) || (await fallback()).approved(changeId, phaseId, iteration),
    escalated: async (changeId, phaseId, iteration) =>
      (await fallback()).escalated(changeId, phaseId, iteration),
  };
}

/**
 * The fixtures walk changes through every phase without units, as they approve gates; this check
 * replaces the units exit check so a seeded change can leave its plan and build phases.
 */
export const noUnitIssues: PhaseExitCheck = { issues: async () => [] };

/**
 * The fixtures approve gates of changes that hold no change document and no spec delta; these
 * conditions refuse no approval.
 */
export const noGateConditions: DefineGateConditions = { refusal: async () => undefined };

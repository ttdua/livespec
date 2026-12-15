import type { GateStatus } from "@livespec/changes";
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

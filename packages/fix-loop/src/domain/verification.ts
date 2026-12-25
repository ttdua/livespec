import type { FindingId, SessionId } from "@livespec/contracts";
import type { LoopFinding, LoopVerdict } from "./facts.ts";

export type FindingVerdict = {
  readonly findingId: FindingId;
  /** Absent for a finding closed before the verifier gave one. */
  readonly verdict?: LoopVerdict;
};

/**
 * The verdicts the verifier's sessions gave, once every finding has one or is closed; else
 * `undefined`. A finding that no longer exists counts as closed.
 */
export function verification(i: {
  readonly findingIds: readonly FindingId[];
  readonly findings: readonly LoopFinding[];
  /** Every session of the verifier's task. */
  readonly sessions: readonly SessionId[];
}): readonly FindingVerdict[] | undefined {
  const verdicts: FindingVerdict[] = [];
  for (const findingId of i.findingIds) {
    const finding = i.findings.find((f) => f.id === findingId);
    const given = finding?.verdicts.findLast((v) => i.sessions.includes(v.sessionId));
    if (given === undefined && finding?.open === true) return undefined;
    verdicts.push({ findingId, ...(given ? { verdict: given.verdict } : {}) });
  }
  return verdicts;
}

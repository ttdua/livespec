import { ScriptedVerify } from "@livespec/contracts/fakes";
import { acceptingModelGuard } from "@livespec/projects/fakes";
import { RecordingDependencyLinker } from "@livespec/repo-git/testing";
import type { EnvironmentProbe } from "../../../apps/web/src/lib/features/environment/server/probe.ts";

/**
 * Verify and environment adapters of `wireApp` for tests: scripted commands, a linker that links
 * nothing, and a probe that reports a current git. The orchestrator model guard accepts every
 * model, so projects need no pool model; `{ poolGuard: true }` leaves the real pool guard in place.
 */
export const verifyFakes = (opts: { poolGuard?: boolean } = {}) => ({
  verify: new ScriptedVerify(),
  linker: new RecordingDependencyLinker(),
  knownSecrets: (): readonly string[] => [],
  environment: { gitVersion: async () => "git version 2.45.1" } satisfies EnvironmentProbe,
  ...(opts.poolGuard === true ? {} : { orchestratorModelGuard: acceptingModelGuard() }),
});

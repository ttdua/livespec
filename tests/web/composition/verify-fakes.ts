import { ScriptedVerify } from "@livespec/contracts/fakes";
import { inMemoryCredentialStore } from "@livespec/model-pools/fakes";
import { acceptingModelGuard } from "@livespec/projects/fakes";
import { RecordingDependencyLinker } from "@livespec/repo-git/testing";
import type { EnvironmentProbe } from "../../../apps/web/src/lib/features/environment/server/probe.ts";

/**
 * Verify and environment adapters of `wireApp` for tests: scripted commands, a linker that links
 * nothing, and a probe that reports a current git. The orchestrator model guard accepts every
 * model, so projects need no pool model; keys live in memory.
 */
export const verifyFakes = () => ({
  verify: new ScriptedVerify(),
  linker: new RecordingDependencyLinker(),
  knownSecrets: (): readonly string[] => [],
  environment: { gitVersion: async () => "git version 2.45.1" } satisfies EnvironmentProbe,
  orchestratorModelGuard: acceptingModelGuard(),
  orchestratorCredentials: inMemoryCredentialStore(),
});

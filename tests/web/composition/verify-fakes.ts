import { ScriptedVerify } from "@livespec/contracts/fakes";
import { RecordingDependencyLinker } from "@livespec/repo-git/testing";

/** Verify adapters of `wireApp` for tests: scripted commands, a linker that links nothing. */
export const verifyFakes = () => ({
  verify: new ScriptedVerify(),
  linker: new RecordingDependencyLinker(),
  knownSecrets: () => [] as readonly string[],
});

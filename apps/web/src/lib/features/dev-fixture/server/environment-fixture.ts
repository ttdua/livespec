import type { EnvironmentProbe } from "#lib/features/environment/server/probe.ts";

/** What `git --version` prints on the reset fixture. */
export const DEFAULT_GIT_OUTPUT = "git version 2.45.1";

export interface EnvironmentFixture {
  readonly probe: EnvironmentProbe;
  /** The `git --version` output the probe reports; `null` means git cannot run. */
  setGitOutput(output: string | null): void;
  reset(): void;
}

export function createEnvironmentFixture(): EnvironmentFixture {
  let output: string | null = DEFAULT_GIT_OUTPUT;
  return {
    probe: { gitVersion: async () => output },
    setGitOutput(next) {
      output = next;
    },
    reset() {
      output = DEFAULT_GIT_OUTPUT;
    },
  };
}

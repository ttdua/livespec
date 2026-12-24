import type { SessionConfinement } from "@livespec/contracts";
import type { SandboxAccess } from "../../src/domain/sandbox-access.ts";
import type { AgentSandbox, SandboxCheck } from "../../src/sandbox/sandbox.ts";

export type PassThroughSandbox = AgentSandbox & {
  /** What every wrapped command was asked to be confined by, in call order. */
  readonly wrapped: { confinement: SessionConfinement; access: SandboxAccess }[];
  /** What `check` answers. */
  result: SandboxCheck;
  /** What `objection` answers. */
  refusal: string | undefined;
  /** How often `check` was called. */
  checks: number;
  /** How often a wrapped command was released. */
  releases: number;
};

/** A sandbox that locks nothing: it records what it was asked to wrap. */
export function passThroughSandbox(): PassThroughSandbox {
  const fake: PassThroughSandbox = {
    wrapped: [],
    result: { ok: true },
    refusal: undefined,
    checks: 0,
    releases: 0,
    async check() {
      fake.checks += 1;
      return fake.result;
    },
    objection: () => fake.refusal,
    async wrap({ command, args }, confinement, access) {
      fake.wrapped.push({ confinement, access });
      return {
        command,
        args,
        release: async () => {
          fake.releases += 1;
        },
      };
    },
  };
  return fake;
}

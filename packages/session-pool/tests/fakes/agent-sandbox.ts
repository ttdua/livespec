import type { SessionConfinement } from "@livespec/contracts";
import type { AgentSandbox, SandboxCheck } from "../../src/sandbox/sandbox.ts";

export type PassThroughSandbox = AgentSandbox & {
  /** The confinement of every wrapped command, in call order. */
  readonly wrapped: SessionConfinement[];
  /** What `check` answers. */
  result: SandboxCheck;
};

/** A sandbox that locks nothing: it records what it was asked to wrap. */
export function passThroughSandbox(): PassThroughSandbox {
  const fake: PassThroughSandbox = {
    wrapped: [],
    result: { ok: true },
    check: async () => fake.result,
    wrap(a, c) {
      fake.wrapped.push(c);
      return a;
    },
  };
  return fake;
}

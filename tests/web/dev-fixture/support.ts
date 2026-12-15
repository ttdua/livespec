import type { Clock } from "@livespec/contracts";
import { noopLogger } from "@livespec/contracts/fakes";

export { noopLogger };
export const systemClockForTests: Clock = { now: () => new Date() };

export type PhaseTimer = {
  /** Ends the current phase and starts `phase`; the first phase is `setup`. */
  mark(phase: string): void;
  /** Ends the last phase; the phase durations when the whole run took longer than the threshold. */
  report(): string | undefined;
};

/** Names the slow phase of a rare CI timeout (#198); a run under the threshold stays silent. */
export function createPhaseTimer(options: {
  readonly thresholdMs: number;
  readonly now?: () => number;
}): PhaseTimer {
  const now = options.now ?? (() => performance.now());
  const start = now();
  const phases: { name: string; ms: number }[] = [];
  let current = { name: "setup", at: start };
  const end = (at: number) => phases.push({ name: current.name, ms: Math.round(at - current.at) });
  return {
    mark(phase) {
      const at = now();
      end(at);
      current = { name: phase, at };
    },
    report() {
      const at = now();
      end(at);
      const total = Math.round(at - start);
      if (total <= options.thresholdMs) return undefined;
      return `${total} ms: ${phases.map((p) => `${p.name} ${p.ms} ms`).join(" > ")}`;
    },
  };
}

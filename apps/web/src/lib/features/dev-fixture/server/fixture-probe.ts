import { domainError, err, ok, type AgentId } from "@livespec/contracts";
import type { CheckFailureCode, ProbeReport } from "@livespec/model-pools";
import type { AgentProbe } from "@livespec/model-pools/server";

export interface FixtureProbe {
  /** Answers by the command of the agent, without starting a process. */
  readonly probe: AgentProbe;
  /** The `pi-acp` answer of this agent offers `count` more models, `extra-1` onwards. */
  addModels(agentId: AgentId, count: number): void;
  /** Forgets the check counts and the extra models. */
  reset(): void;
}

type Models = ProbeReport["models"];

const PI_MODELS: Models = [
  { id: "model-a", thinkingLevels: ["off", "low", "high", "xhigh"] },
  { id: "model-b", thinkingLevels: ["low", "medium"] },
];

const OLD_PI_MESSAGE =
  "pi 1.0.3 is not supported; pi-acp needs pi >= 1.0.4 (Install it with `npm install -g @earendil-works/pi-coding-agent`)";

const failed = (code: CheckFailureCode, message: string) => err(domainError(code, message));

/** Whether the `nth` check (from 1) of an agent with this command reaches the `pi-acp` answer. */
const STARTS: ReadonlyMap<string, (nth: number) => boolean> = new Map([
  ["pi-acp", () => true],
  ["flaky-acp", (nth: number) => nth > 1],
  ["decay-acp", (nth: number) => nth === 1],
]);

export function createFixtureProbe(): FixtureProbe {
  const checks = new Map<AgentId, number>();
  const extra = new Map<AgentId, number>();
  const modelsOf = (id: AgentId): Models => [
    ...PI_MODELS,
    ...Array.from({ length: extra.get(id) ?? 0 }, (_, i) => ({
      id: `extra-${i + 1}`,
      thinkingLevels: ["low", "medium"],
    })),
  ];
  return {
    probe: {
      async check({ id, command }) {
        const nth = (checks.get(id) ?? 0) + 1;
        checks.set(id, nth);
        if (command === "old-pi-acp") return failed("protocol-error", OLD_PI_MESSAGE);
        if (STARTS.get(command)?.(nth) !== true) {
          return failed("start-failed", `cannot start ${command}`);
        }
        return ok({ models: modelsOf(id) });
      },
    },
    addModels: (agentId, count) => void extra.set(agentId, count),
    reset() {
      checks.clear();
      extra.clear();
    },
  };
}

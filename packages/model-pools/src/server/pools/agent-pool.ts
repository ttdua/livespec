import {
  domainError,
  err,
  ok,
  type AgentId,
  type Async,
  type Clock,
  type Logger,
  type Tracer,
} from "@livespec/contracts";
import {
  rediscover,
  validateAgentPatch,
  validateNewAgent,
  type AgentPatch,
  type CheckResult,
  type ModelRegistry,
  type NewAgentInput,
  type WorkerAgent,
} from "../../index.ts";
import type { AgentProbe } from "../../adapters/ports.ts";
import type { PoolsRepository } from "../ports.ts";
import type { Serial } from "../serial.ts";
import { traced } from "@livespec/contracts/app";

export type AgentPool = {
  listAgents(): Promise<readonly WorkerAgent[]>;
  addAgent(input: NewAgentInput): Async<WorkerAgent, "invalid-agent" | "agent-exists">;
  editAgent(
    id: AgentId,
    patch: AgentPatch,
  ): Async<WorkerAgent, "invalid-agent" | "agent-not-found">;
  checkAgent(id: AgentId): Async<CheckResult, "agent-not-found">;
};

type Deps = {
  repo: PoolsRepository;
  probe: AgentProbe;
  registry: ModelRegistry;
  clock: Clock;
  logger: Logger;
  tracer: Tracer;
  serial: Serial;
  probeTimeoutMs?: number;
};

const notFound = (id: AgentId) =>
  err(domainError("agent-not-found" as const, `agent not found: ${id}`));

export function createAgentPool(deps: Deps): AgentPool {
  const { repo, probe, registry, clock, logger, tracer, serial } = deps;

  /** Probes outside the chain; only the write half is serialised. */
  async function check(id: AgentId) {
    const agent = await repo.findAgent(id);
    if (agent === undefined) return notFound(id);
    const options =
      deps.probeTimeoutMs === undefined ? undefined : { timeoutMs: deps.probeTimeoutMs };
    const probed = await probe.check(agent, options);
    const at = clock.now();
    const result: CheckResult = probed.ok
      ? { ok: true, at }
      : { ok: false, at, code: probed.error.code, message: probed.error.message };
    if (!probed.ok) {
      logger.warn("agent check failed", { "agent.id": id, code: probed.error.code });
    }
    await serial(async () => {
      const latest = await repo.findAgent(id);
      if (latest === undefined) return;
      await repo.saveAgent({ ...latest, lastCheck: result });
      if (probed.ok) {
        const merged = rediscover(await repo.listModels(), id, probed.value, registry);
        await repo.saveModels(merged.filter((m) => m.ref.agentId === id));
      }
    });
    return ok(result);
  }

  return {
    listAgents: () => repo.listAgents(),
    addAgent: (input) =>
      traced(tracer, "pools.add-agent", { "agent.id": input.id }, () =>
        serial(async () => {
          const valid = validateNewAgent(input);
          if (!valid.ok) return valid;
          const inserted = await repo.insertAgent(valid.value);
          return inserted.ok ? ok(valid.value) : inserted;
        }),
      ),
    editAgent: (id, patch) =>
      traced(tracer, "pools.edit-agent", { "agent.id": id }, () =>
        serial(async () => {
          const agent = await repo.findAgent(id);
          if (agent === undefined) return notFound(id);
          const valid = validateAgentPatch(agent, patch);
          if (!valid.ok) return valid;
          await repo.saveAgent(valid.value);
          return ok(valid.value);
        }),
      ),
    checkAgent: (id) => traced(tracer, "pools.check-agent", { "agent.id": id }, () => check(id)),
  };
}

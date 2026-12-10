import type { Clock, EventBus, IdGenerator, Logger, Tracer } from "@livespec/contracts";
import type { AgentProbe } from "../adapters/ports.ts";
import type { ModelRegistry } from "../index.ts";
import { createAgentPool, type AgentPool } from "./pools/agent-pool.ts";
import { createCandidates, type Candidates } from "./pools/candidates.ts";
import { createModelEdits, type ModelEdits } from "./pools/model-edits.ts";
import { createPoolEvents } from "./pools/pool-events.ts";
import { createOrchestratorPool, type OrchestratorPool } from "./pools/orchestrator-pool.ts";
import type { PoolsRepository } from "./ports.ts";
import { createSerial } from "./serial.ts";
import { createSlotLedger, type SessionLimits, type SlotLedger } from "./slot-ledger.ts";

export type ModelPools = OrchestratorPool &
  AgentPool &
  ModelEdits &
  Candidates & { readonly slots: SlotLedger };

export type ModelPoolsDeps = {
  repo: PoolsRepository;
  probe: AgentProbe;
  registry: ModelRegistry;
  limits: SessionLimits;
  clock: Clock;
  logger: Logger;
  tracer: Tracer;
  bus: EventBus;
  ids: IdGenerator;
  probeTimeoutMs?: number;
};

export function createModelPools(deps: ModelPoolsDeps): ModelPools {
  const { repo, registry, tracer } = deps;
  const serial = createSerial();
  const events = createPoolEvents(deps);
  const slots = createSlotLedger({
    limits: deps.limits,
    agentLimit: async (id) => (await repo.findAgent(id))?.sessionLimit,
    modelLimit: async (ref) => (await repo.findModel(ref))?.sessionLimit,
  });
  return {
    ...createOrchestratorPool({ repo, registry, tracer, serial, events }),
    ...createAgentPool({ ...deps, serial, events }),
    ...createModelEdits({ repo, tracer, serial, events }),
    ...createCandidates({ repo, slots }),
    slots,
  };
}

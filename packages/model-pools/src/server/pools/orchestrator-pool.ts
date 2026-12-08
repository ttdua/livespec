import {
  domainError,
  err,
  ok,
  type Async,
  type DomainError,
  type Tracer,
} from "@livespec/contracts";
import { PI_AI_AGENT_ID, type ModelRegistry, type OrchestratorModel } from "../../index.ts";
import type { PoolsRepository } from "../ports.ts";
import type { Serial } from "../serial.ts";
import { traced } from "@livespec/contracts/app";

export type OrchestratorPool = {
  listOrchestrator(): Promise<readonly OrchestratorModel[]>;
  addOrchestratorModel(
    modelId: string,
    notes?: string,
  ): Async<OrchestratorModel, "unknown-model" | "model-exists">;
  removeOrchestratorModel(modelId: string): Promise<void>;
};

type Deps = { repo: PoolsRepository; registry: ModelRegistry; tracer: Tracer; serial: Serial };

export function createOrchestratorPool(deps: Deps): OrchestratorPool {
  const { repo, registry, tracer, serial } = deps;
  return {
    listOrchestrator: () => repo.listOrchestrator(),
    addOrchestratorModel: (modelId, notes = "") =>
      traced(tracer, "pools.add-orchestrator-model", {}, () =>
        serial(async () => {
          if (registry.lookup(modelId) === undefined) {
            return err<DomainError<"unknown-model">>(
              domainError("unknown-model", `unknown model: ${modelId}`),
            );
          }
          const model: OrchestratorModel = {
            ref: { agentId: PI_AI_AGENT_ID, modelId },
            notes,
          };
          const inserted = await repo.insertOrchestrator(model);
          return inserted.ok ? ok(model) : inserted;
        }),
      ),
    removeOrchestratorModel: async (modelId) => {
      await tracer.span("pools.remove-orchestrator-model", () =>
        serial(async () => {
          await repo.removeOrchestrator(modelId);
        }),
      );
    },
  };
}

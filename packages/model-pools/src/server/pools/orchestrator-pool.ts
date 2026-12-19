import {
  domainError,
  err,
  ok,
  type Async,
  type DomainError,
  type Tracer,
} from "@livespec/contracts";
import { traced } from "@livespec/contracts/app";
import { decideAddOrchestratorModel } from "../../domain/orchestrator-providers.ts";
import { PI_AI_AGENT_ID, type ModelRegistry, type OrchestratorModel } from "../../index.ts";
import type { OrchestratorModelUsage, PoolsRepository } from "../ports.ts";
import type { Serial } from "../serial.ts";
import type { PoolEvents } from "./pool-events.ts";

export type OrchestratorPool = {
  listOrchestrator(): Promise<readonly OrchestratorModel[]>;
  addOrchestratorModel(
    modelId: string,
    notes?: string,
  ): Async<OrchestratorModel, "unknown-provider" | "unknown-model" | "model-exists">;
  removeOrchestratorModel(modelId: string): Async<void, "model-in-use">;
};

type Deps = {
  repo: PoolsRepository;
  registry: ModelRegistry;
  usage: OrchestratorModelUsage;
  tracer: Tracer;
  serial: Serial;
  events: PoolEvents;
};

export function createOrchestratorPool(deps: Deps): OrchestratorPool {
  const { repo, registry, usage, tracer, serial, events } = deps;
  return {
    listOrchestrator: () => repo.listOrchestrator(),
    addOrchestratorModel: (modelId, notes = "") =>
      traced(tracer, "pools.add-orchestrator-model", {}, async () => {
        const result = await serial(async () => {
          const decided = decideAddOrchestratorModel(
            modelId,
            await repo.listProviders(),
            await repo.listOrchestrator(),
            (providerSlashId) => registry.lookup(providerSlashId) !== undefined,
          );
          if (!decided.ok) return decided;
          const model: OrchestratorModel = {
            ref: { agentId: PI_AI_AGENT_ID, modelId },
            notes,
          };
          const inserted = await repo.insertOrchestrator(model);
          return inserted.ok ? ok(model) : inserted;
        });
        if (result.ok) await events.changed({ scope: "orchestrator", modelId });
        return result;
      }),
    removeOrchestratorModel: (modelId) =>
      traced(tracer, "pools.remove-orchestrator-model", {}, async () => {
        const result = await serial(async () => {
          const projects = await usage.projectsUsing(modelId);
          if (projects.length > 0) {
            return err<DomainError<"model-in-use">>(
              domainError("model-in-use", `model ${modelId} is used by a project`, {
                projects: projects.map((p) => ({ ...p })),
              }),
            );
          }
          return ok(await repo.removeOrchestrator(modelId));
        });
        if (!result.ok) return result;
        if (result.value) await events.changed({ scope: "orchestrator", modelId });
        return ok(undefined);
      }),
  };
}

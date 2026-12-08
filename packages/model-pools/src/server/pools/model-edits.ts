import {
  domainError,
  err,
  ok,
  type AgentId,
  type Async,
  type ModelRef,
  type ModelScoring,
  type Result,
  type Tracer,
} from "@livespec/contracts";
import {
  applyMeasuredLoss,
  applyScoring,
  applyUserEdit,
  type ModelPatch,
  type WorkerModel,
} from "../../index.ts";
import type { PoolsRepository } from "../ports.ts";
import type { Serial } from "../serial.ts";
import { traced } from "@livespec/contracts/app";

export type ModelEdits = {
  listModels(agentId?: AgentId): Promise<readonly WorkerModel[]>;
  editModel(
    ref: ModelRef,
    patch: ModelPatch,
  ): Async<WorkerModel, "invalid-model" | "model-not-found">;
  applyScoring(ref: ModelRef, s: ModelScoring): Async<WorkerModel, "model-not-found">;
  reportCacheLoss(ref: ModelRef): Async<WorkerModel, "model-not-found">;
};

type Deps = { repo: PoolsRepository; tracer: Tracer; serial: Serial };

export function createModelEdits(deps: Deps): ModelEdits {
  const { repo, tracer, serial } = deps;

  /** Reads, transforms and saves one model inside the serial chain. */
  function modify<E>(ref: ModelRef, transform: (m: WorkerModel) => Result<WorkerModel, E>) {
    return serial(async () => {
      const found = await repo.findModel(ref);
      if (found === undefined) {
        return err(domainError("model-not-found" as const, `model not found: ${ref.modelId}`));
      }
      const next = transform(found);
      if (!next.ok) return next;
      await repo.saveModels([next.value]);
      return ok(next.value);
    });
  }

  const attrs = (ref: ModelRef) => ({ "agent.id": ref.agentId });

  return {
    listModels: (agentId) => repo.listModels(agentId),
    editModel: (ref, patch) =>
      traced(tracer, "pools.edit-model", attrs(ref), () =>
        modify(ref, (m) => applyUserEdit(m, patch)),
      ),
    applyScoring: (ref, s) =>
      traced(tracer, "pools.apply-scoring", attrs(ref), () =>
        modify(ref, (m) => ok(applyScoring(m, s))),
      ),
    reportCacheLoss: (ref) =>
      traced(tracer, "pools.report-cache-loss", attrs(ref), () =>
        modify(ref, (m) => ok(applyMeasuredLoss(m))),
      ),
  };
}

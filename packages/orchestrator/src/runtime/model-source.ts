import type { Models } from "@earendil-works/pi-ai";
import { createModels } from "@earendil-works/pi-ai/models";
import {
  domainError,
  err,
  type DomainError,
  type ModelRef,
  type Result,
} from "@livespec/contracts";
import { isolatedAuthContext } from "./auth.ts";

export const MODEL_UNAVAILABLE_REASONS = [
  "not-in-pool",
  "unknown-provider",
  "no-credential",
] as const;
export type ModelUnavailableReason = (typeof MODEL_UNAVAILABLE_REASONS)[number];

export type ReadyModel = Readonly<{ provider: string; modelId: string }>;

/** `details.reason` is a {@link ModelUnavailableReason}. */
export type ModelUnavailable = DomainError<"model-unavailable">;

/**
 * Where the orchestrator gets its models. `models()` is one app-wide `Models` built with
 * {@link isolatedAuthContext}; the harness calls it at each use. `check` answers per project model before a wake.
 */
export type OrchestratorModelSource = Readonly<{
  models(): Models;
  check(ref: ModelRef): Promise<Result<ReadyModel, ModelUnavailable>>;
}>;

export const modelUnavailable = (reason: ModelUnavailableReason): ModelUnavailable =>
  domainError("model-unavailable", `orchestrator model unavailable: ${reason}`, { reason });

/** The source wired until orchestrator providers exist: no provider, every model `no-credential`. */
export const unavailableModelSource: OrchestratorModelSource = (() => {
  const models = createModels({ authContext: isolatedAuthContext });
  return {
    models: () => models,
    check: async () => err(modelUnavailable("no-credential")),
  };
})();

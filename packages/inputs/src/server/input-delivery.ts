import type {
  AgentSessionErrorCode,
  AgentSessionPort,
  DeliverResult,
  DomainError,
  InputId,
  Result,
  SessionId,
} from "@livespec/contracts";
import type { InputsDeps } from "./deps.ts";
import { deliverQueued } from "./deliver.ts";
import { createSessionChains } from "./session-chain.ts";

export type DeliveryError = DomainError<AgentSessionErrorCode | "store-failed">;

export type DeliveryReport = {
  readonly delivered: readonly { inputId: InputId; result: DeliverResult }[];
};

export type InputDeliveryDeps = InputsDeps & { readonly port: AgentSessionPort };

/** Port side of the queue: hands Inputs to agent sessions and records what they read. */
export type InputDelivery = {
  deliver(s: SessionId, opts: { wake: boolean }): Promise<Result<DeliveryReport, DeliveryError>>;
  /** Resolves once all work queued on the session's chain, read updates included, has run. */
  settled(s: SessionId): Promise<void>;
};

export function createInputDelivery(deps: InputDeliveryDeps): InputDelivery {
  const chains = createSessionChains();
  return {
    deliver: (s, opts) => deliverQueued(deps, chains, s, opts),
    settled: (s) => chains.run([s], async () => undefined),
  };
}

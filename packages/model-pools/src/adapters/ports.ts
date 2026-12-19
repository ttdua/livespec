import type { Async } from "@livespec/contracts";
import type { DiscoveredModel, OrchestratorProvider } from "../domain/orchestrator-providers.ts";
import type {
  CheckFailureCode,
  OrchestratorModel,
  ProbeReport,
  WorkerAgent,
} from "../domain/values.ts";

/** Starts an agent command and reads the models and thinking levels it advertises. */
export interface AgentProbe {
  check(agent: WorkerAgent, options?: { timeoutMs?: number }): Async<ProbeReport, CheckFailureCode>;
}

/** Lists the models a custom provider's endpoint offers; stores nothing. */
export interface ProviderModelCatalog {
  list(
    provider: Extract<OrchestratorProvider, { kind: "custom" }>,
    key: string | undefined,
  ): Async<readonly DiscoveredModel[], "discovery-failed">;
}

/** What the orchestrator model source reads from the pool. */
export interface OrchestratorPoolReader {
  listOrchestrator(): Promise<readonly OrchestratorModel[]>;
  findProvider(id: string): Promise<OrchestratorProvider | undefined>;
}

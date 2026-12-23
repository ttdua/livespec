import { type DomainError, type Result } from "@livespec/contracts";
import type { DiscoveredModel } from "../../src/domain/orchestrator-providers.ts";
import type { ProviderModelCatalog } from "../../src/adapters/ports.ts";

/** Answers every discovery with the given result. */
export function scriptedProviderCatalog(
  answer: Result<readonly DiscoveredModel[], DomainError<"discovery-failed">>,
): ProviderModelCatalog {
  return { list: () => Promise.resolve(answer) };
}

import { untrack } from "svelte";
import { getOrchestratorProviders } from "../remote/orchestrator-providers.remote.ts";
import { getPoolsVersions, getWorkerPool } from "../remote/worker-pool.remote.ts";
import { onPoolsReleased, refreshBehind } from "./pool-mutations.ts";

/**
 * Keeps the pool views of the page current: reads a side again when a live version, or the end of
 * an own mutation, shows that its view is behind.
 */
export function usePoolsLive(): void {
  const live = getPoolsVersions();
  let releases = $state(0);
  $effect(() =>
    onPoolsReleased(() => {
      releases += 1;
    }),
  );
  $effect(() => {
    void releases;
    const current = live.current;
    if (current === undefined) return;
    untrack(() => {
      void refreshBehind(getWorkerPool(), current.worker);
      void refreshBehind(getOrchestratorProviders(), current.orchestrator);
    });
  });
}

import type { EventBus } from "@livespec/contracts";
import type { CloneJobStore } from "./clone-job-store.ts";

/** One bus subscription for the app: clone progress events update the job of their project. */
export function subscribeCloneProgress(bus: EventBus, store: CloneJobStore): () => void {
  return bus.subscribe("project.clone-progress", (e) => {
    store.update(e.projectId, { phase: e.payload.phase, percent: e.payload.percent });
  });
}

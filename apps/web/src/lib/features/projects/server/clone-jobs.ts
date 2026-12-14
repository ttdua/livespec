import type { ProjectId } from "@livespec/contracts";
import type { Connection } from "@livespec/forge";
import type { Project } from "@livespec/projects";
import { createCloneJobStore, type CloneJobState, type CloneJobStore } from "./clone-job-store.ts";
import { runCloneJob, type CloneJobDeps } from "./run-clone-job.ts";

export interface CloneJobs {
  start(p: Project, c: Connection): void;
  state(id: ProjectId): CloneJobState | undefined;
  cancel(id: ProjectId): void;
  watch(id: ProjectId, onChange: () => void): () => void;
  /** Aborts and awaits every job, then forgets them. For the dev fixture only. */
  reset(): Promise<void>;
}

/** The app-scope facade over the store and the job runner. */
export function createCloneJobs(
  d: Omit<CloneJobDeps, "store"> & { store?: CloneJobStore },
): CloneJobs {
  const store = d.store ?? createCloneJobStore();
  const deps: CloneJobDeps = { ...d, store };
  return {
    start(p, c) {
      void runCloneJob(deps, p, c);
    },
    state: (id) => store.state(id),
    cancel: (id) => store.cancel(id),
    watch: (id, onChange) => store.watch(id, onChange),
    async reset() {
      await store.abortAll();
      store.clear();
    },
  };
}

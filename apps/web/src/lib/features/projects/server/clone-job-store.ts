import type { ProjectId } from "@livespec/contracts";

export type ClonePhase = "counting" | "receiving" | "resolving";

export type CloneJobOutcome = "running" | "succeeded" | "cancelled" | { failed: string };

export type CloneJobState = {
  outcome: CloneJobOutcome;
  phase?: ClonePhase;
  percent?: number;
};

export interface CloneJobStore {
  /** Registers a running job; `done` settles when the job has ended. Returns its abort signal. */
  begin(id: ProjectId, done: Promise<void>): AbortSignal;
  /** Ignored after `finish`, since bus delivery can lag. */
  update(id: ProjectId, p: { phase: ClonePhase; percent: number }): void;
  finish(id: ProjectId, outcome: Exclude<CloneJobOutcome, "running">): void;
  /** Aborts a running job; a no-op when finished or unknown. */
  cancel(id: ProjectId): void;
  state(id: ProjectId): CloneJobState | undefined;
  watch(id: ProjectId, onChange: () => void): () => void;
  /** Aborts running jobs and waits for them to end. */
  abortAll(): Promise<void>;
  clear(): void;
}

type Job = {
  state: CloneJobState;
  readonly controller: AbortController;
  readonly done: Promise<void>;
};

export function createCloneJobStore(): CloneJobStore {
  const jobs = new Map<ProjectId, Job>();
  const watchers = new Map<ProjectId, Set<() => void>>();

  const notify = (id: ProjectId): void => {
    for (const onChange of [...(watchers.get(id) ?? [])]) onChange();
  };
  const running = (id: ProjectId): Job | undefined => {
    const job = jobs.get(id);
    return job?.state.outcome === "running" ? job : undefined;
  };

  return {
    begin(id, done) {
      const controller = new AbortController();
      jobs.set(id, { state: { outcome: "running" }, controller, done });
      notify(id);
      return controller.signal;
    },
    update(id, p) {
      const job = running(id);
      if (job === undefined) return;
      job.state = { outcome: "running", phase: p.phase, percent: p.percent };
      notify(id);
    },
    finish(id, outcome) {
      const job = running(id);
      if (job === undefined) return;
      job.state = { outcome };
      notify(id);
    },
    cancel: (id) => running(id)?.controller.abort(),
    state: (id) => {
      const state = jobs.get(id)?.state;
      return state === undefined ? undefined : { ...state };
    },
    watch(id, onChange) {
      const set = watchers.get(id) ?? new Set<() => void>();
      set.add(onChange);
      watchers.set(id, set);
      return () => void set.delete(onChange);
    },
    async abortAll() {
      const pending: Promise<void>[] = [];
      for (const job of jobs.values()) {
        if (job.state.outcome !== "running") continue;
        job.controller.abort();
        pending.push(job.done);
      }
      await Promise.all(pending);
    },
    clear() {
      jobs.clear();
    },
  };
}

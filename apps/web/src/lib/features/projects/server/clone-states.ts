import type { ProjectId } from "@livespec/contracts";
import { liveValue } from "#lib/server/live/live-value.ts";
import type { CloneJobState } from "./clone-job-store.ts";
import type { CloneJobs } from "./clone-jobs.ts";

const same = (a: CloneJobState | null, b: CloneJobState | null): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/** Yields the job's state (`null` for an unknown job) now and after every change of it. */
export function cloneStates(
  jobs: Pick<CloneJobs, "state" | "watch">,
  id: ProjectId,
  abort: AbortSignal,
): AsyncGenerator<CloneJobState | null> {
  return liveValue(
    async () => jobs.state(id) ?? null,
    (onSignal) => jobs.watch(id, onSignal),
    abort,
    same,
  );
}

/** The stream of an id that cannot name a job: `null` once. */
export async function* noJob(): AsyncGenerator<null> {
  yield null;
}

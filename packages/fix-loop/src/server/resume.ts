import { recordStops, readRepo } from "./build-store.ts";
import type { LoopRuntime } from "./deps.ts";
import type { Driver } from "./driver.ts";
import { errorName } from "./error-name.ts";
import { cancelDispatch } from "./review-end.ts";

export type Resume = {
  readonly driver: Driver;
  readonly reviews: Driver;
  /** Lets the commands through. */
  open(): void;
  /** Resolves when the service is disposed. */
  readonly disposed: Promise<void>;
};

async function attempt(rt: LoopRuntime, code: string, work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch (error) {
    rt.logger.error("fix loop resume failed", { code, error: errorName(error) });
  }
}

/** Records, from the store alone, the stops whose events were missed. */
async function recordMissed(rt: LoopRuntime): Promise<void> {
  const builds = await readRepo(rt).unsettledBuilds();
  for (const changeId of new Set(builds.map((b) => b.changeId))) {
    await attempt(rt, "stops-failed", async () => void (await recordStops(rt, changeId)));
  }
}

/** Cancels the dispatches the previous run was still opening: their callers got no answer. */
async function cancelHalfOpened(rt: LoopRuntime): Promise<void> {
  for (const d of await readRepo(rt).activeReviews()) {
    if (d.state.kind !== "opening") continue;
    await attempt(rt, "review-cancel-failed", async () => {
      await cancelDispatch(rt, d, "app-restarted", "nothing");
    });
  }
}

async function requestBuilds(rt: LoopRuntime, driver: Driver): Promise<void> {
  for (const build of await readRepo(rt).unsettledBuilds()) driver.request(build.unitId);
}

async function requestReviews(rt: LoopRuntime, reviews: Driver): Promise<void> {
  for (const d of await readRepo(rt).activeReviews()) reviews.request(d.sessionId);
}

/**
 * Continues after a start: the missed stops and half-opened reviews first, then the commands
 * pass; the steps run once
 * the session pool has recovered. Never rejects.
 */
export async function resume(rt: LoopRuntime, r: Resume): Promise<void> {
  await attempt(rt, "stops-failed", () => recordMissed(rt));
  await attempt(rt, "reviews-failed", () => cancelHalfOpened(rt));
  r.open();
  await attempt(rt, "recovery-failed", () => Promise.race([rt.sessions.recovered(), r.disposed]));
  if (rt.signal.aborted) return;
  r.driver.open();
  r.reviews.open();
  await attempt(rt, "build-requests-failed", () => requestBuilds(rt, r.driver));
  await attempt(rt, "review-requests-failed", () => requestReviews(rt, r.reviews));
}

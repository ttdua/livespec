import { recordStops, readRepo } from "./build-store.ts";
import type { LoopRuntime } from "./deps.ts";
import type { Driver } from "./driver.ts";
import { errorName } from "./error-name.ts";

export type Resume = {
  readonly driver: Driver;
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

async function requestUnsettled(rt: LoopRuntime, driver: Driver): Promise<void> {
  for (const build of await readRepo(rt).unsettledBuilds()) driver.request(build.unitId);
}

/**
 * Continues after a start: the missed stops first, then the commands pass; the steps run once
 * the session pool has recovered. Never rejects.
 */
export async function resume(rt: LoopRuntime, r: Resume): Promise<void> {
  await attempt(rt, "stops-failed", () => recordMissed(rt));
  r.open();
  await attempt(rt, "recovery-failed", () => Promise.race([rt.sessions.recovered(), r.disposed]));
  if (rt.signal.aborted) return;
  r.driver.open();
  await attempt(rt, "requests-failed", () => requestUnsettled(rt, r.driver));
}

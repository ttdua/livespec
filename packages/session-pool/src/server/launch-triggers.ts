import type { PoolCore } from "./context.ts";

/**
 * Runs the scheduler after a change that may let a waiting launch start: a worker model or agent, a
 * project's or the app's settings, or the tier cut points. The publisher does not wait for a launch.
 * Returns the unsubscribe function.
 */
export function subscribeLaunchTriggers(core: PoolCore): () => void {
  const { bus } = core.deps;
  const stops = [
    bus.subscribe("pools.changed", (e) => {
      if (e.payload.scope === "worker") core.kick();
    }),
    bus.subscribe("project.settings-changed", () => core.kick()),
    bus.subscribe("app.settings-changed", () => core.kick()),
    bus.subscribe("decider.tuned", (e) => {
      if (e.payload.parameter !== "tier-cuts") return;
      core.decisions.cutPointsChanged();
      core.kick();
    }),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}

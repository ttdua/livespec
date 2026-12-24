import type { Resolver, Scope } from "@livespec/di";
import {
  ClockToken,
  EventBusToken,
  IdGeneratorToken,
  StoreToken,
} from "#lib/server/composition/tokens.ts";
import { resetFixtureState } from "./fixture-reset.ts";
import type { Handles } from "./handles.ts";
import { settingsResetPorts } from "./settings-ports.ts";
import { resetSettingsScenario } from "./settings-reset.ts";

/** Deletes the worker models, the decider entries and the strategy, and resets the probe and the catalog. */
async function clearPoolValues(
  scope: Resolver,
  handles: Pick<Handles, "probe" | "catalog">,
): Promise<void> {
  const db = scope.resolve(StoreToken);
  for (const table of ["pool_models", "decider_entries", "decider_settings"] as const) {
    await db.deleteFrom(table).execute();
  }
  handles.probe.reset();
  handles.catalog.reset();
}

/** Deletes the runtimes and their tool reports, then publishes `pools.changed` for both scopes. */
async function clearRuntimes(scope: Resolver): Promise<void> {
  const db = scope.resolve(StoreToken);
  await db.deleteFrom("runtime_tool_reports").execute();
  await db.deleteFrom("pool_agents").execute();
  const ids = scope.resolve(IdGeneratorToken);
  const occurredAt = scope.resolve(ClockToken).now();
  await scope.resolve(EventBusToken).publish(
    (["worker", "orchestrator"] as const).map((side) => ({
      id: ids.next("event"),
      type: "pools.changed" as const,
      occurredAt,
      payload: { scope: side },
    })),
  );
}

/** Empties what the seeds and journeys stored; deletes the runtimes last, after the seeded sessions are closed. */
export async function resetStoredFixture(scope: Scope, handles: Handles): Promise<void> {
  await clearPoolValues(scope, handles);
  await resetSettingsScenario(settingsResetPorts(scope));
  await resetFixtureState(scope, handles);
  await clearRuntimes(scope);
}

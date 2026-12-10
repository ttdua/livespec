import { err, ok, type Async, type AppEventOf } from "@livespec/contracts";
import { transact } from "@livespec/store";
import { changeAppSettings, defaultAppSettings } from "../domain/app-settings.ts";
import { validateAppSettingsPatch } from "../domain/validate-settings.ts";
import type { AppSettings, HistoryEntry, Versioned } from "../domain/values.ts";
import { reposFor, type ProjectServiceDeps, type SettingsUnit } from "./deps.ts";
import { publishAfterCommit, traced } from "@livespec/contracts/app";

export type AppSettingsDeps = ProjectServiceDeps;

export type AppSettingsService = {
  ensure(home: string): Promise<Versioned<AppSettings>>;
  get(): Promise<Versioned<AppSettings>>;
  change(
    expectedVersion: number,
    patch: unknown,
  ): Async<Versioned<AppSettings>, "invalid-settings" | "settings-conflict">;
  history(): Promise<readonly HistoryEntry<AppSettings>[]>;
};

const missing = () => new Error("app settings missing");

async function ensureSettings(
  deps: AppSettingsDeps,
  home: string,
): Promise<Versioned<AppSettings>> {
  const defaults = defaultAppSettings(home);
  if (!defaults.ok) throw new Error(`invalid home: ${defaults.error.message}`);
  const { value } = await transact(deps.db, deps.clock, async (uow: SettingsUnit) => {
    const { appSettings } = reposFor(deps.repos, uow);
    const initial: Versioned<AppSettings> = { version: 1, value: defaults.value };
    await appSettings.insertInitial(initial, {
      version: 1,
      settings: defaults.value,
      changed: [],
      changedAt: deps.clock.now(),
    });
    const current = await appSettings.get();
    if (current === undefined) throw missing();
    return current;
  });
  return value;
}

async function getSettings(deps: AppSettingsDeps): Promise<Versioned<AppSettings>> {
  const current = await deps.repos(deps.db).appSettings.get();
  if (current === undefined) throw missing();
  return current;
}

async function changeSettings(
  deps: AppSettingsDeps,
  expectedVersion: number,
  patchInput: unknown,
): Async<Versioned<AppSettings>, "invalid-settings" | "settings-conflict"> {
  const { value, appEvents } = await transact(deps.db, deps.clock, async (uow: SettingsUnit) => {
    const { appSettings } = reposFor(deps.repos, uow);
    const current = await appSettings.get();
    if (current === undefined) throw missing();
    const patch = validateAppSettingsPatch(patchInput, current.value);
    if (!patch.ok) return err(patch.error);
    const decided = changeAppSettings(current, expectedVersion, patch.value, deps.clock.now());
    if (!decided.ok) return err(decided.error);
    if (decided.value.kind === "unchanged") return ok(current);
    const { next, history } = decided.value;
    const saved = await appSettings.save(expectedVersion, next, history);
    if (!saved.ok) return err(saved.error);
    uow.recordAppEvent(settingsChangedEvent(deps, next.version, history.changed));
    return ok(next);
  });
  await publishAfterCommit(deps.bus, appEvents, deps.logger);
  return value;
}

function settingsChangedEvent(
  deps: AppSettingsDeps,
  version: number,
  changed: readonly string[],
): AppEventOf<"app.settings-changed"> {
  return {
    id: deps.ids.next("event"),
    type: "app.settings-changed",
    occurredAt: deps.clock.now(),
    payload: { version, changed },
  };
}

/** Defects throw, so this wraps the span directly instead of using `traced`. */
function tracedEnsure(deps: AppSettingsDeps, home: string): Promise<Versioned<AppSettings>> {
  return deps.tracer.span("projects.ensure-app-settings", async (span) => {
    try {
      return await ensureSettings(deps, home);
    } catch (error) {
      span.recordError(error);
      throw error;
    }
  });
}

export function createAppSettingsService(deps: AppSettingsDeps): AppSettingsService {
  return {
    ensure: (home) => tracedEnsure(deps, home),
    get: () => getSettings(deps),
    change: (expectedVersion, patch) =>
      traced(deps.tracer, "projects.change-app-settings", {}, () =>
        changeSettings(deps, expectedVersion, patch),
      ),
    history: () => deps.repos(deps.db).appSettings.history(),
  };
}

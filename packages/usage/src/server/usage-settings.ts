import { domainError, err, ok, type Async } from "@livespec/contracts";
import { validateUsageSettings, type UsageSettings, type Versioned } from "../domain/settings.ts";
import { SettingsRepository } from "../store/index.ts";
import type { UsageDeps } from "./deps.ts";
import { traced } from "@livespec/contracts/app";

export type UsageSettingsService = {
  get(): Promise<Versioned<UsageSettings>>;
  update(
    expectedVersion: number,
    raw: unknown,
  ): Async<Versioned<UsageSettings>, "settings-conflict" | "invalid-settings">;
};

export function createUsageSettings(deps: UsageDeps): UsageSettingsService {
  const repo = new SettingsRepository(deps.db);
  const get = () => repo.get(deps.clock.now());
  return {
    get,
    update: (expectedVersion, raw) =>
      traced(deps.tracer, "usage.update-settings", {}, async () => {
        const checked = validateUsageSettings(raw);
        if (!checked.ok) return err(checked.error);
        await get(); // makes sure the row exists before the versioned update
        const saved = await repo.update(expectedVersion, checked.value, deps.clock.now());
        if (saved === undefined) {
          return err(
            domainError("settings-conflict", "usage settings changed since they were read"),
          );
        }
        return ok(saved);
      }),
  };
}

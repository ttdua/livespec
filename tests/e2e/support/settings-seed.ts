import type { WebScreen } from "@e2e-dev/web";
import * as v from "valibot";
import { REMOTE, callRemote, ensureApp } from "./remote-bridge.ts";

export type SettingsVariant =
  "skills-imported" | "skill-changed" | "spec-init-available" | "dsn-stored";

const seededSettingsSchema = v.object({
  projectId: v.string(),
  heldProjectId: v.string(),
  skillFolders: v.object({ pair: v.string(), empty: v.string(), outside: v.string() }),
  servers: v.array(v.string()),
});

export type SeededSettings = v.InferOutput<typeof seededSettingsSchema>;

export async function seedSettings(
  screen: WebScreen,
  options: { rows?: 1 | 20; variant?: SettingsVariant } = {},
): Promise<SeededSettings> {
  await ensureApp(screen);
  const json = await callRemote(screen, REMOTE, "seedSettings", options);
  return v.parse(seededSettingsSchema, JSON.parse(v.parse(v.string(), json)));
}

/** Stores a failed `fixture.effect` (the dev fixture handler succeeds on retry). */
export async function seedFailedEffect(
  screen: WebScreen,
  effect: { key: string; lastError: string },
): Promise<void> {
  await ensureApp(screen);
  await callRemote(screen, REMOTE, "seedFailedEffect", effect);
}

/** Total read calls the settings services served since the last reset. */
export async function settingsCalls(screen: WebScreen): Promise<number> {
  return v.parse(v.number(), await callRemote(screen, REMOTE, "settingsCalls"));
}

import * as v from "valibot";

export const SETTINGS_TABS = ["app", "skills", "mcp"] as const;

export const settingsTabSchema = v.picklist(SETTINGS_TABS);
export type SettingsTab = v.InferOutput<typeof settingsTabSchema>;

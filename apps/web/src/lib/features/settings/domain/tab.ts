import * as v from "valibot";
import {
  SETTINGS_TABS,
  settingsTabSchema,
  type SettingsTab,
} from "../schemas/settings-tab.schema.ts";

export { SETTINGS_TABS, type SettingsTab };

/** Anything that reads query parameters: `URLSearchParams` or SvelteKit's read-only view. */
export type ParamSource = Pick<URLSearchParams, "get">;

export const DEFAULT_TAB: SettingsTab = "app";

export const TAB_LABELS: Readonly<Record<SettingsTab, string>> = {
  app: "App",
  skills: "Skills",
  mcp: "MCP servers",
};

/** The tab named by `?tab=`; unknown or missing is `app`. */
export function parseTab(params: ParamSource): SettingsTab {
  const parsed = v.safeParse(settingsTabSchema, params.get("tab"));
  return parsed.success ? parsed.output : DEFAULT_TAB;
}

/** `?tab=<tab>`, empty for the default tab. */
export const tabSearch = (tab: SettingsTab): string => (tab === DEFAULT_TAB ? "" : `?tab=${tab}`);

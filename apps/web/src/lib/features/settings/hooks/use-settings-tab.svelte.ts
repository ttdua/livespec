import { resolve } from "$app/paths";
import { parseTab, tabSearch, type ParamSource, type SettingsTab } from "../domain/tab.ts";

export interface SettingsTabState {
  /** The tab named by `?tab=`; `app` when missing or unknown. */
  readonly tab: SettingsTab;
  /** Link target of a tab. */
  href(tab: SettingsTab): string;
}

class SettingsTabHook implements SettingsTabState {
  readonly tab: SettingsTab;

  constructor(params: () => ParamSource) {
    this.tab = $derived(parseTab(params()));
  }

  href = (tab: SettingsTab): string => resolve("/settings") + tabSearch(tab);
}

export function useSettingsTab(params: () => ParamSource): SettingsTabState {
  return new SettingsTabHook(params);
}

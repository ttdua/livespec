import { switchPack } from "../remote/project-settings.remote.ts";

export interface PackSwitch {
  readonly form: typeof switchPack;
}

export function usePackSwitch(): PackSwitch {
  return { form: switchPack };
}

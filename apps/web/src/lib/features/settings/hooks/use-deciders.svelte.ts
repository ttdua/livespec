import {
  getDeciders,
  moveDecider,
  removeDecider,
  saveDecider,
  setDeciderStrategy,
  switchDecider,
} from "../remote/deciders.remote.ts";
import { deciderEntrySchema } from "../schemas/decider.schema.ts";

export type DeciderSaveForm = ReturnType<ReturnType<typeof saveDecider.for>["preflight"]>;
export type DeciderRemoveForm = ReturnType<typeof removeDecider.for>;
export type DeciderSwitchForm = ReturnType<typeof switchDecider.for>;
export type DeciderMoveForm = ReturnType<typeof moveDecider.for>;
export type StrategySaveForm = typeof setDeciderStrategy;

/** Key of the add form; an edit form is keyed `edit:<id>` so an entry named `new` cannot share it. */
const ADD_KEY = "new";

export interface Deciders {
  readonly listing: ReturnType<typeof getDeciders>;
  readonly strategy: StrategySaveForm;
  readonly add: DeciderSaveForm;
  edit(id: string): DeciderSaveForm;
  remove(id: string): DeciderRemoveForm;
  toggle(id: string): DeciderSwitchForm;
  move(id: string): DeciderMoveForm;
}

export function useDeciders(): Deciders {
  return {
    get listing() {
      return getDeciders();
    },
    strategy: setDeciderStrategy,
    get add() {
      return saveDecider.for(ADD_KEY).preflight(deciderEntrySchema);
    },
    edit: (id) => saveDecider.for(`edit:${id}`).preflight(deciderEntrySchema),
    remove: (id) => removeDecider.for(id),
    toggle: (id) => switchDecider.for(id),
    move: (id) => moveDecider.for(id),
  };
}

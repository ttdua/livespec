import type { DeciderEntry } from "@livespec/decider-system-one";

/** The edit form the Deciders section has open: its form key and the entry as it was opened. */
export type EditingDecider = { readonly key: string; readonly entry: DeciderEntry };

/** What the Deciders section holds besides the list. */
export type DeciderPanel = {
  /** How many edit forms were opened; it makes each form key new. */
  readonly openings: number;
  readonly editing?: EditingDecider | undefined;
  /** The refusal of a row action on a removed entry, naming the entry. */
  readonly notice?: string | undefined;
};

export const EMPTY_PANEL: DeciderPanel = { openings: 0 };

/** Opens the edit form of `entry` on a copy of it, replacing the open one. */
export function opened(panel: DeciderPanel, entry: DeciderEntry): DeciderPanel {
  const openings = panel.openings + 1;
  return {
    ...panel,
    openings,
    editing: { key: `edit:${entry.id}:${openings}`, entry: { ...entry } },
  };
}

export function closed(panel: DeciderPanel): DeciderPanel {
  return { ...panel, editing: undefined };
}

/**
 * After the answer to the save of the form `key`. A save that stored closes that form and clears the
 * notice; a refusal because the entry is `gone` changes nothing, the form shows it.
 */
export function saveAnswered(
  panel: DeciderPanel,
  key: string,
  gone: string | undefined,
): DeciderPanel {
  if (gone !== undefined) return panel;
  const editing = panel.editing?.key === key ? undefined : panel.editing;
  return { ...panel, editing, notice: undefined };
}

/** After the answer to a row action on the entry `id`. */
export function rowAnswered(
  panel: DeciderPanel,
  id: string,
  gone: string | undefined,
): DeciderPanel {
  return { ...panel, notice: gone === undefined ? undefined : `${id}: ${gone}` };
}

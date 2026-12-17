import type { DialogItemSource } from "#lib/features/dialogs/server/item-source.ts";

/** Static dev source for the `fixture-related` kind: every id loads, nothing ever changes. */
export const fixtureRelatedSource: DialogItemSource = {
  kind: "fixture-related",
  load: async (id) => ({
    ref: { kind: "fixture-related", id },
    title: `Related fixture ${id}`,
    version: "0",
    related: {},
    body: {},
  }),
  watch: () => () => {},
};

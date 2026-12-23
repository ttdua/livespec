import type { DialogItemSource } from "#lib/features/dialogs/server/item-source.ts";
import type { FixtureSource } from "./fixture-source.ts";

/**
 * Dev source of the `fixture-live` kind: it follows the versions of the `fixture` items, so the
 * fixture edits and removals drive it too.
 */
export function createFixtureLiveSource(fixture: FixtureSource): DialogItemSource {
  return {
    kind: "fixture-live",
    async load(id) {
      const version = fixture.current(id);
      if (version === null) return null;
      return {
        ref: { kind: "fixture-live", id },
        title: `Live fixture ${id}`,
        version,
        related: {
          work: [
            // No dialog is registered for this kind: the row is text only.
            {
              ref: { kind: "fixture-none", id },
              kind: "fixture-none",
              title: `Unregistered ${id}`,
              state: "open",
            },
          ],
        },
        body: { value: version },
      };
    },
    version: async (id) => fixture.current(id),
    watch: (id, onChange) => fixture.watch(id, onChange),
  };
}

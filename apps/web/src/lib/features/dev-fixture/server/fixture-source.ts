import type { ItemView, RelatedRow } from "#lib/features/dialogs/domain.ts";
import type { DialogItemSource } from "#lib/features/dialogs/server/item-source.ts";

export interface FixtureSource extends DialogItemSource {
  bump(id: string): void;
  remove(id: string): void;
  reset(): void;
  /** Current number of active watchers. */
  watchers(): number;
}

const PARAGRAPHS = 60;

const row = (id: string, title: string): RelatedRow => ({
  ref: { kind: "fixture", id },
  kind: "fixture",
  title,
  state: "open",
});

/** In-memory dev source: every id loads unless removed; `bump` changes the version. */
export function createFixtureSource(): FixtureSource {
  const versions = new Map<string, number>();
  const removed = new Set<string>();
  const watchers = new Map<string, Set<() => void>>();

  const notify = (id: string): void => {
    for (const onChange of watchers.get(id) ?? []) onChange();
  };

  return {
    kind: "fixture",
    async load(id): Promise<ItemView | null> {
      if (removed.has(id)) return null;
      return {
        ref: { kind: "fixture", id },
        title: `Fixture ${id}`,
        version: String(versions.get(id) ?? 0),
        related: {
          spec: [row(`${id}-spec`, `Spec ${id}`)],
          work: [],
          origin: [row(`${id}-origin`, `Origin ${id}`)],
        },
        body: { paragraphs: PARAGRAPHS },
      };
    },
    watch(id, onChange) {
      const set = watchers.get(id) ?? new Set();
      watchers.set(id, set);
      // A fresh wrapper keeps two subscriptions with the same callback apart.
      const entry = () => onChange();
      set.add(entry);
      return () => {
        set.delete(entry);
        if (set.size === 0) watchers.delete(id);
      };
    },
    bump(id) {
      versions.set(id, (versions.get(id) ?? 0) + 1);
      notify(id);
    },
    remove(id) {
      removed.add(id);
      notify(id);
    },
    reset() {
      removed.clear();
      versions.clear();
    },
    watchers: () => [...watchers.values()].reduce((n, set) => n + set.size, 0),
  };
}

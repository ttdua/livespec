import type { ItemView, RelatedRow } from "#lib/features/dialogs/domain.ts";
import type { DialogItemSource } from "#lib/features/dialogs/server/item-source.ts";

export interface FixtureSource extends DialogItemSource {
  bump(id: string): void;
  remove(id: string): void;
  reset(): void;
  /** Makes `load` return `count` related work rows for the id. */
  setRelated(id: string, count: number): void;
  /** Number of `load` calls since creation or the last `reset`. */
  loads(): number;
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
  const related = new Map<string, number>();
  let loadCalls = 0;
  const watchers = new Map<string, Set<() => void>>();

  const notify = (id: string): void => {
    for (const onChange of watchers.get(id) ?? []) onChange();
  };

  return {
    kind: "fixture",
    async load(id): Promise<ItemView | null> {
      loadCalls++;
      if (removed.has(id)) return null;
      return {
        ref: { kind: "fixture", id },
        title: `Fixture ${id}`,
        version: String(versions.get(id) ?? 0),
        related: {
          spec: [row(`${id}-spec`, `Spec ${id}`)],
          work: Array.from({ length: related.get(id) ?? 0 }, (_, n) =>
            row(`${id}-rel${n + 1}`, `Work ${id} ${n + 1}`),
          ),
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
      related.clear();
      loadCalls = 0;
    },
    setRelated(id, count) {
      related.set(id, count);
    },
    loads: () => loadCalls,
    watchers: () => [...watchers.values()].reduce((n, set) => n + set.size, 0),
  };
}

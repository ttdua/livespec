import { withPanelVersion, type ItemView, type RelatedRow } from "#lib/features/dialogs/domain.ts";
import type { DialogItemSource } from "#lib/features/dialogs/server/item-source.ts";

export interface FixtureSource extends DialogItemSource {
  bump(id: string): void;
  /** Changes only the panel part of the item's version. */
  bumpPanel(id: string): void;
  remove(id: string): void;
  reset(): void;
  /** The item's version without a load; `null` once removed. */
  current(id: string): string | null;
  /** Makes `load` return `count` related work rows for the id. */
  setRelated(id: string, count: number): void;
  /** Makes the item with the id (or the work row with that id) carry a change's cost. */
  setCostTarget(id: string, target: CostTarget): void;
  /** Number of `load` calls since creation or the last `reset`. */
  loads(): number;
  /** Current number of active watchers. */
  watchers(): number;
}

export type CostTarget = { projectId: string; changeId: string };

const PARAGRAPHS = 60;

/** The item whose `origin` group also lists a row of a kind that has no dialog. */
const NO_DIALOG_ID = "no-dialog";

const row = (id: string, title: string): RelatedRow => ({
  ref: { kind: "fixture", id },
  kind: "fixture",
  title,
  state: "open",
});

const unregisteredRow = (id: string): RelatedRow => ({
  ref: { kind: "memo", id },
  kind: "memo",
  title: `Note ${id}`,
  state: "open",
});

/** In-memory dev source: every id loads unless removed; `bump` changes the version. */
export function createFixtureSource(): FixtureSource {
  const versions = new Map<string, number>();
  const panels = new Map<string, number>();
  const removed = new Set<string>();
  const related = new Map<string, number>();
  const targets = new Map<string, CostTarget>();
  let loadCalls = 0;
  const watchers = new Map<string, Set<() => void>>();

  const notify = (id: string): void => {
    for (const onChange of watchers.get(id) ?? []) onChange();
  };

  const versionOf = (id: string): string => {
    const item = String(versions.get(id) ?? 0);
    const panel = panels.get(id) ?? 0;
    return panel === 0 ? item : withPanelVersion(item, panel);
  };

  const current = (id: string): string | null => (removed.has(id) ? null : versionOf(id));

  return {
    kind: "fixture",
    current,
    async load(id): Promise<ItemView | null> {
      loadCalls++;
      if (removed.has(id)) return null;
      const workCount = related.get(id) ?? 0;
      const workCosts = Array.from({ length: workCount }, (_, n) => {
        const rowId = `${id}-rel${n + 1}`;
        const target = targets.get(rowId);
        return target === undefined ? [] : [{ id: rowId, ...target }];
      }).flat();
      const cost = targets.get(id);
      return {
        ref: { kind: "fixture", id },
        title: `Fixture ${id}`,
        version: versionOf(id),
        related: {
          spec: [row(`${id}-spec`, `Spec ${id}`)],
          work: Array.from({ length: related.get(id) ?? 0 }, (_, n) =>
            row(`${id}-rel${n + 1}`, `Work ${id} ${n + 1}`),
          ),
          origin: [
            row(`${id}-origin`, `Origin ${id}`),
            ...(id === NO_DIALOG_ID ? [unregisteredRow(id)] : []),
          ],
        },
        body: {
          paragraphs: PARAGRAPHS,
          ...(cost === undefined ? {} : { cost }),
          ...(workCosts.length === 0 ? {} : { workCosts }),
        },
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
    bumpPanel(id) {
      panels.set(id, (panels.get(id) ?? 0) + 1);
      notify(id);
    },
    remove(id) {
      removed.add(id);
      notify(id);
    },
    reset() {
      removed.clear();
      versions.clear();
      panels.clear();
      related.clear();
      targets.clear();
      loadCalls = 0;
    },
    setCostTarget(id, target) {
      targets.set(id, target);
    },
    setRelated(id, count) {
      related.set(id, count);
    },
    loads: () => loadCalls,
    watchers: () => [...watchers.values()].reduce((n, set) => n + set.size, 0),
  };
}

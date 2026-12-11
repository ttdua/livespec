import { domainError, err, ok, type Result, type Tracer } from "@livespec/contracts";
import {
  validateEntry,
  type DeciderEntry,
  type DeciderStrategy,
  type EntryDraft,
  type EntryError,
} from "../domain/entry.ts";
import type { DeciderStore } from "./ports.ts";
import type { Serial } from "./serial.ts";
import type { EntryPatch } from "./types.ts";

type Deps = { store: DeciderStore; serial: Serial; tracer: Tracer };
type Done<T> = Promise<Result<T, EntryError>>;

export type EntryManagement = {
  addEntry(draft: EntryDraft): Done<DeciderEntry>;
  editEntry(id: string, patch: EntryPatch): Done<DeciderEntry>;
  removeEntry(id: string): Done<void>;
  setEnabled(id: string, enabled: boolean): Done<DeciderEntry>;
  reorderEntries(ids: readonly string[]): Done<void>;
  setStrategy(strategy: DeciderStrategy): Promise<void>;
};

const notFound = (id: string) => err(domainError("not-found" as const, `decider ${id} not found`));

export function createEntryManagement(deps: Deps): EntryManagement {
  const { store, serial, tracer } = deps;
  const run = <T>(name: string, fn: () => Done<T>): Done<T> =>
    tracer.span(`deciders.entries.${name}`, () => serial(fn));

  async function find(id: string): Promise<DeciderEntry | undefined> {
    return (await store.listEntries()).find((e) => e.id === id);
  }

  async function change(
    id: string,
    apply: (e: DeciderEntry) => Result<DeciderEntry, EntryError>,
  ): Done<DeciderEntry> {
    const current = await find(id);
    if (current === undefined) return notFound(id);
    const next = apply(current);
    if (!next.ok) return next;
    await store.saveEntry(next.value);
    return next;
  }

  return {
    addEntry: (draft) =>
      run("add", async () => {
        const valid = validateEntry(draft);
        if (!valid.ok) return valid;
        const entries = await store.listEntries();
        const position = entries.reduce((max, e) => Math.max(max, e.position + 1), 0);
        const entry: DeciderEntry = { ...draft, enabled: draft.enabled ?? true, position };
        const inserted = await store.insertEntry(entry);
        return inserted.ok ? ok(entry) : inserted;
      }),
    editEntry: (id, patch) =>
      run("edit", () =>
        change(id, (current) => {
          const { position, enabled, ...fields } = current;
          const valid = validateEntry({
            ...fields,
            ...patch,
            id,
            enabled: patch.enabled ?? enabled,
          });
          return valid.ok
            ? ok({ ...valid.value, enabled: valid.value.enabled ?? enabled, position })
            : valid;
        }),
      ),
    setEnabled: (id, enabled) => run("enable", () => change(id, (e) => ok({ ...e, enabled }))),
    removeEntry: (id) =>
      run("remove", async () => ((await store.removeEntry(id)) ? ok(undefined) : notFound(id))),
    reorderEntries: (ids) =>
      run("reorder", async () => {
        const current = (await store.listEntries()).map((e) => e.id);
        const known = new Set(current);
        const missing = ids.find((id) => !known.has(id));
        if (missing !== undefined) return notFound(missing);
        // Unlisted entries follow the listed ones in their current order: no duplicate positions.
        const listed = new Set(ids);
        await store.reorder([...listed, ...current.filter((id) => !listed.has(id))]);
        return ok(undefined);
      }),
    setStrategy: (strategy) => serial(() => store.setStrategy(strategy)),
  };
}

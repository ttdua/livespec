import { describe, expect, test } from "bun:test";
import type { ItemView } from "../../../apps/web/src/lib/features/dialogs/domain.ts";
import {
  itemVersions,
  loadItem,
} from "../../../apps/web/src/lib/features/dialogs/server/item.service.ts";
import type {
  DialogItemSource,
  DialogItemSources,
} from "../../../apps/web/src/lib/features/dialogs/server/item-source.ts";

function stub() {
  let version: string | null = "1";
  const listeners = new Set<() => void>();
  const source: DialogItemSource = {
    kind: "fx",
    load: async (id) =>
      id === "a" && version !== null
        ? ({ ref: { kind: "fx", id }, title: "A", version, related: {}, body: null } as ItemView)
        : null,
    watch: (_id, cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
  return {
    sources: new Map([["fx", source]]) as DialogItemSources,
    listeners,
    set(v: string | null) {
      version = v;
      for (const l of listeners) l();
    },
  };
}

describe("loadItem", () => {
  test("unknown kind → null; missing id → null; found → view", async () => {
    const s = stub();
    expect(await loadItem(s.sources, { kind: "nope", id: "a" })).toBeNull();
    expect(await loadItem(s.sources, { kind: "fx", id: "zzz" })).toBeNull();
    expect((await loadItem(s.sources, { kind: "fx", id: "a" }))?.title).toBe("A");
  });
});

describe("itemVersions", () => {
  test("yields versions, null after removal, abort unsubscribes", async () => {
    const s = stub();
    const ac = new AbortController();
    const it = itemVersions(s.sources, { kind: "fx", id: "a" }, ac.signal);
    expect((await it.next()).value).toBe("1");
    s.set("2");
    expect((await it.next()).value).toBe("2");
    s.set(null);
    expect((await it.next()).value).toBeNull();
    const pending = it.next();
    ac.abort();
    expect((await pending).done).toBe(true);
    expect(s.listeners.size).toBe(0);
  });
});

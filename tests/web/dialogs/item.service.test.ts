import { describe, expect, test } from "bun:test";
import {
  loadItem,
  stackVersions,
} from "../../../apps/web/src/lib/features/dialogs/server/item.service.ts";
import type {
  DialogItemSource,
  DialogItemSources,
} from "../../../apps/web/src/lib/features/dialogs/server/item-source.ts";

function stub() {
  const versions = new Map<string, string | null>([
    ["a", "1"],
    ["b", "1"],
  ]);
  const listeners = new Set<() => void>();
  const source: DialogItemSource = {
    kind: "fx",
    load: async (id) => {
      const version = versions.get(id) ?? null;
      return version === null
        ? null
        : { ref: { kind: "fx", id }, title: "A", version, related: {}, body: null };
    },
    watch: (_id, cb) => {
      const entry = () => cb();
      listeners.add(entry);
      return () => listeners.delete(entry);
    },
  };
  return {
    sources: new Map([["fx", source]]) satisfies DialogItemSources,
    listeners,
    set(v: string | null, id = "a") {
      versions.set(id, v);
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

describe("stackVersions", () => {
  test("one stream for many refs: yields the map, again when one changes, abort unsubscribes all", async () => {
    const s = stub();
    const ac = new AbortController();
    const refs = [
      { kind: "fx", id: "a" },
      { kind: "fx", id: "b" },
      { kind: "nope", id: "c" },
      { kind: "fx", id: "a" },
    ];
    const it = stackVersions(s.sources, refs, ac.signal);
    expect((await it.next()).value).toEqual({ "fx:a": "1", "fx:b": "1", "nope:c": null });
    // One subscription per distinct known item.
    expect(s.listeners.size).toBe(2);
    s.set("2", "b");
    expect((await it.next()).value).toEqual({ "fx:a": "1", "fx:b": "2", "nope:c": null });
    s.set(null, "a");
    expect((await it.next()).value).toEqual({ "fx:a": null, "fx:b": "2", "nope:c": null });
    const pending = it.next();
    ac.abort();
    expect((await pending).done).toBe(true);
    expect(s.listeners.size).toBe(0);
  });

  test("a signal that changes nothing yields nothing", async () => {
    const s = stub();
    const ac = new AbortController();
    const it = stackVersions(s.sources, [{ kind: "fx", id: "a" }], ac.signal);
    expect((await it.next()).value).toEqual({ "fx:a": "1" });
    s.set("1", "b");
    s.set("2", "a");
    expect((await it.next()).value).toEqual({ "fx:a": "2" });
    ac.abort();
  });
});

describe("Version read without loading", () => {
  test("a source with `version` yields it on each signal and is never loaded", async () => {
    let version: string | null = "1";
    let loads = 0;
    let signal = () => {};
    const source: DialogItemSource = {
      kind: "fx",
      load: async () => {
        loads++;
        return null;
      },
      version: async () => version,
      watch: (_id, onChange) => {
        signal = onChange;
        return () => {};
      },
    };
    const ac = new AbortController();
    const it = stackVersions(new Map([["fx", source]]), [{ kind: "fx", id: "a" }], ac.signal);
    expect((await it.next()).value).toEqual({ "fx:a": "1" });
    version = "2";
    signal();
    expect((await it.next()).value).toEqual({ "fx:a": "2" });
    // `null` from `version` means gone; it does not fall back to `load`.
    version = null;
    signal();
    expect((await it.next()).value).toEqual({ "fx:a": null });
    expect(loads).toBe(0);
    ac.abort();
  });
});

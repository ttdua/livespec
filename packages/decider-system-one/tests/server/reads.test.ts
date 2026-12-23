import { describe, expect, test } from "bun:test";
import { CHANGE, buildKit } from "../testing/service-kit.ts";
import { idOf } from "@livespec/contracts";
import { memoryDeciderStore } from "../fakes/memory-store.ts";
import { decisionOf } from "../testing/store-contract.ts";
import type { DeciderStore } from "../../src/server/ports.ts";
import { defined } from "../testing/defined.ts";

function counting(): { store: DeciderStore; reads: () => number } {
  const inner = memoryDeciderStore();
  let n = 0;
  const store = new Proxy(inner, {
    get(target, prop, receiver) {
      const member: unknown = Reflect.get(target, prop, receiver);
      if (typeof member !== "function") return member;
      return (...args: unknown[]) => {
        if (String(prop).startsWith("list") || String(prop).startsWith("get")) n++;
        const result: unknown = Reflect.apply(member, target, args);
        return result;
      };
    },
  });
  return { store, reads: () => n };
}

describe("reads", () => {
  test("listDeciders returns entries in position order with the strategy and no key value", async () => {
    const k = await buildKit();
    await k.list.setStrategy("round-robin");
    await k.list.reorderEntries(["C", "A", "B"]);
    const listing = await k.list.listDeciders();
    expect(listing.entries.map((e) => e.id)).toEqual(["C", "A", "B"]);
    expect(listing.strategy).toBe("round-robin");
    expect(Object.keys(defined(listing.entries[0])).toSorted()).toEqual(
      ["enabled", "id", "keyEnv", "model", "position", "timeoutMs", "url"].toSorted(),
    );
  });

  test("listDecisions returns one change's decisions in time order", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    const other = idOf("change", "change-other");
    for (const [id, at] of [
      ["d3", "12:00"],
      ["d1", "10:00"],
      ["d2", "11:00"],
    ] as const) {
      await k.store.insertDecision(
        decisionOf(id, { changeId: CHANGE }, `2026-12-11T${at}:00.000Z`),
      );
    }
    await k.store.insertDecision(decisionOf("o1", { changeId: other }));
    const listed = await k.list.listDecisions(CHANGE);
    expect(listed.map((d) => d.id)).toEqual(["d1", "d2", "d3"]);
  });

  test("the number of store reads does not depend on the number of decisions", async () => {
    const counts: number[] = [];
    for (const rows of [5, 500]) {
      const c = counting();
      const k = await buildKit({ store: c.store, entryIds: ["A"] });
      for (let i = 0; i < rows; i++) {
        await c.store.insertDecision(decisionOf(`d${i}`, { changeId: CHANGE }));
      }
      const before = c.reads();
      await k.list.listDecisions(CHANGE);
      await k.list.listDeciders();
      counts.push(c.reads() - before);
    }
    expect(counts[0]).toBe(defined(counts[1]));
  });
});

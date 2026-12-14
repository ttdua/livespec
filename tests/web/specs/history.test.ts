import { describe, expect, test } from "bun:test";
import { idOf, type ChangeId } from "@livespec/contracts";
import type { ItemVersion } from "@livespec/durable-docs";
import { historyEntries } from "../../../apps/web/src/lib/features/specs/domain.ts";

const c1 = idOf("change", "c1");
const c2 = idOf("change", "c2");
const names = new Map<ChangeId, string>([
  [c1, "seed-docs"],
  [c2, "tighten-limits"],
]);

function version(
  id: string,
  v: number,
  changeId: ChangeId,
  at: string,
  removed = false,
): ItemVersion {
  return {
    itemId: idOf("doc", id),
    kind: "glossary-term",
    version: v,
    content: { term: "T", definition: "d" },
    removed,
    changeId,
    createdAt: new Date(at),
  };
}

const titles = new Map([
  [idOf("doc", "a"), "Alpha"],
  [idOf("doc", "b"), "Beta"],
]);

describe("historyEntries", () => {
  test("newest createdAt first with change names and titles", () => {
    const out = historyEntries(
      [version("a", 1, c1, "2026-01-01T00:00:00Z"), version("a", 2, c2, "2026-02-01T00:00:00Z")],
      titles,
      names,
    );
    expect(out).toEqual([
      {
        itemId: "a",
        itemTitle: "Alpha",
        version: 2,
        changeName: "tighten-limits",
        removed: false,
        createdAt: "2026-02-01T00:00:00.000Z",
      },
      {
        itemId: "a",
        itemTitle: "Alpha",
        version: 1,
        changeName: "seed-docs",
        removed: false,
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ]);
  });

  test("ties order by item id, then version descending", () => {
    const at = "2026-01-01T00:00:00Z";
    const out = historyEntries(
      [version("b", 1, c1, at), version("a", 1, c1, at), version("a", 2, c1, at)],
      titles,
      names,
    );
    expect(out.map((e) => `${e.itemId}${e.version}`)).toEqual(["a2", "a1", "b1"]);
  });

  test("carries the removed flag", () => {
    const out = historyEntries([version("a", 3, c1, "2026-01-01T00:00:00Z", true)], titles, names);
    expect(out[0]?.removed).toBe(true);
  });

  test("an unknown change shows its id; an unknown title falls back to the item id", () => {
    const out = historyEntries(
      [version("zz", 1, idOf("change", "gone"), "2026-01-01T00:00:00Z")],
      titles,
      names,
    );
    expect(out[0]?.changeName).toBe("gone");
    expect(out[0]?.itemTitle).toBe("zz");
  });
});

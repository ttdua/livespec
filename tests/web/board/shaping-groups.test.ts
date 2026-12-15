import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { ShapingRow } from "@livespec/shapings";
import { shapingGroups } from "../../../apps/web/src/lib/features/board/domain/shaping-groups.ts";
import { at } from "./support.ts";

function shaping(
  title: string,
  status: ShapingRow["status"],
  sources: ShapingRow["sources"] = [],
): ShapingRow {
  // oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion -- test fixture: only the fields the board reads
  return {
    id: idOf("shaping", title.replaceAll(" ", "-")),
    title,
    status,
    sources,
    updatedAt: at(3),
  } as unknown as ShapingRow;
}

test("Shapings grouped by status", () => {
  const groups = shapingGroups([
    shaping("d", "declined"),
    shaping("i", "investigating"),
    shaping("w", "waiting-for-you"),
    shaping("a", "approved"),
  ]);
  expect(groups.map((g) => g.label)).toEqual([
    "Waiting for you",
    "Investigating",
    "Approved",
    "Declined",
  ]);
  expect(groups.filter((g) => g.folded).map((g) => g.label)).toEqual(["Approved", "Declined"]);
});

test("Shaping row", () => {
  const [group] = shapingGroups([
    shaping("Rate limits", "investigating", [
      { kind: "issue", number: 12, version: "1", title: "t" },
      { kind: "message", messageId: "m", version: "1" },
      { kind: "reference", ref: "docs/x.md", version: "1" },
    ]),
  ]);
  const row = group?.rows[0];
  expect(row?.name).toBe("Rate limits");
  expect(row?.refs).toEqual(["#12", "chat", "docs/x.md"]);
  expect(row?.reasons).toEqual(["investigating"]);
  expect(row?.waiting).toBe(false);
  expect(row?.actions).toEqual([]);
});

test("a waiting Shaping keeps its status verbatim", () => {
  const row = shapingGroups([shaping("w", "waiting-for-you")])[0]?.rows[0];
  expect(row?.waiting).toBe(true);
  expect(row?.reasons).toEqual(["waiting-for-you"]);
});

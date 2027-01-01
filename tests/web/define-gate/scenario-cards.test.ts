import { describe, expect, test } from "bun:test";
import { commentTargets } from "../../../apps/web/src/lib/features/define-gate/domain/comment-targets.ts";
import { specChanges } from "../../../apps/web/src/lib/features/define-gate/domain/spec-entries.ts";
import { capability, items, ops, requirement, scenario } from "./docs.ts";

const living = (scenarios: ReturnType<typeof scenario>[]) => [
  items.capability("a", capability("alpha")),
  items.requirement("r1", requirement("a", "Per-IP cap", 1, "Text.", scenarios)),
];

const changed = (before: ReturnType<typeof scenario>[], after: ReturnType<typeof scenario>[]) => {
  const changes = specChanges(living(before), [
    ops.requirement("r1", "change", requirement("a", "Per-address cap", 1, "Text.", after)),
  ]);
  const [entry] = changes.capabilities[0]?.requirements ?? [];
  if (entry === undefined) throw new Error("no entry");
  return { changes, entry };
};

describe("scenario cards", () => {
  test("Scenarios of a changed requirement", () => {
    const kept = scenario("Kept", ["a call"], ["it passes"]);
    const { entry } = changed(
      [kept, scenario("Over", ["a flood"], ["it is refused"]), scenario("Old", ["x"], ["y"])],
      [kept, scenario("Over", ["a flood"], ["it is queued"]), scenario("Fresh", ["x"], ["y"])],
    );
    expect(entry.title).toEqual([
      { kind: "same", text: "Per-" },
      { kind: "removed", text: "IP" },
      { kind: "added", text: "address" },
      { kind: "same", text: " cap" },
    ]);
    expect(entry.scenarios.map((card) => [card.name, card.state])).toEqual([
      ["Kept", "same"],
      ["Over", "changed"],
      ["Fresh", "new"],
      ["Old", "removed"],
    ]);
    const over = entry.scenarios[1];
    expect(over?.whenLines).toEqual([[{ kind: "same", text: "a flood" }]]);
    expect(over?.thenLines).toEqual([
      [
        { kind: "same", text: "it is " },
        { kind: "removed", text: "refused" },
        { kind: "added", text: "queued" },
      ],
    ]);
  });

  test("a line added above an unchanged one leaves that one unchanged", () => {
    const { entry } = changed(
      [scenario("Over", ["a flood"], ["it is refused"])],
      [scenario("Over", ["at night", "a flood"], [])],
    );
    expect(entry.scenarios[0]?.whenLines).toEqual([
      [{ kind: "added", text: "at night" }],
      [{ kind: "same", text: "a flood" }],
    ]);
    expect(entry.scenarios[0]?.thenLines).toEqual([[{ kind: "removed", text: "it is refused" }]]);
  });

  test("only the first scenario of a name is a comment target", () => {
    const twin = (then: string) => scenario("Burst / 1", ["x"], [then]);
    const { changes, entry } = changed([twin("a"), twin("b")], [twin("a"), twin("c")]);
    expect(entry.scenarios.map((card) => [card.state, card.target])).toEqual([
      ["same", "scenario/r1/Burst%20%2F%201"],
      ["changed", undefined],
    ]);
    expect([...commentTargets(changes)]).toEqual(["requirement/r1", "scenario/r1/Burst%20%2F%201"]);
  });
});

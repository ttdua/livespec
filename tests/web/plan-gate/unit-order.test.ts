import { describe, expect, test } from "bun:test";
import { unitLevels } from "../../../apps/web/src/lib/features/plan-gate/domain/unit-order.ts";
import { shownUnit } from "./plans.ts";

const namesOf = (levels: ReturnType<typeof unitLevels>) =>
  levels.map((level) => level.map(({ name }) => name));

describe("order of the units", () => {
  test("Order follows the dependencies", () => {
    const levels = unitLevels([shownUnit("form", { after: ["api"] }), shownUnit("api")]);

    expect(namesOf(levels)).toEqual([["api"], ["form"]]);
    expect(levels[1]?.[0]?.after).toEqual(["api"]);
  });

  test("a unit is below the longest path to it", () => {
    const units = [
      shownUnit("db"),
      shownUnit("api", { after: ["db"] }),
      shownUnit("form", { after: ["db", "api"] }),
    ];

    expect(namesOf(unitLevels(units))).toEqual([["db"], ["api"], ["form"]]);
  });

  test("Independent units", () => {
    expect(unitLevels([shownUnit("api"), shownUnit("form")])).toEqual([]);
  });

  test("Order follows the dependencies: 30 units that each depend on all before", () => {
    const names = Array.from({ length: 30 }, (_, i) => `u${i}`);

    const levels = unitLevels(
      names.map((name, i) => shownUnit(name, { after: names.slice(0, i) })),
    );

    expect(namesOf(levels)).toEqual(names.map((name) => [name]));
  });

  test("a cycle and a unit that is gone end the path", () => {
    const units = [shownUnit("a", { after: ["b", "gone"] }), shownUnit("b", { after: ["a"] })];

    expect(unitLevels(units).flat()).toHaveLength(2);
  });
});

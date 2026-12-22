import { describe, expect, test } from "bun:test";
import { extractChips, formatChip } from "../../src/domain/chips.ts";
import { formatReference } from "../../src/domain/reference.ts";

describe("extractChips", () => {
  test("extracts chips in order with positions", () => {
    const a = formatChip("Cap", { kind: "requirement", id: "r/1", version: 2 });
    const b = formatChip("Change", { kind: "change", id: "c1", version: 1 });
    const text = `see ${a} and ${b}!`;
    const chips = extractChips(text);
    expect(chips.map((c) => c.label)).toEqual(["Cap", "Change"]);
    expect(chips.map((c) => formatReference(c.reference))).toEqual([
      "ref:requirement/r%2F1@2",
      "ref:change/c1@1",
    ]);
    expect(chips.map((c) => text.slice(c.start, c.end))).toEqual([a, b]);
  });
  test("label with brackets and backslash round-trips", () => {
    const ref = { kind: "change", id: "c1", version: 1 } as const;
    const chips = extractChips(`x ${formatChip("a]b\\c", ref)}`);
    expect(chips.map((c) => c.label)).toEqual(["a]b\\c"]);
  });
  test.each(["a/b", "100%", "x@y", "p)q", "équipe"])("id %s round-trips through a chip", (id) => {
    const ref = { kind: "unit", id, version: 4 } as const;
    const chip = formatChip("L", ref);
    const chips = extractChips(`x ${chip} y`);
    expect(chips).toHaveLength(1);
    expect(chips[0]?.reference).toEqual(ref);
    expect(`x ${chip} y`.slice(chips[0]?.start, chips[0]?.end)).toBe(chip);
  });
  test("broken chips stay text", () => {
    expect(extractChips("@[x](ref:change/c1) and @[y](ref:widget/w@1)")).toEqual([]);
  });
});

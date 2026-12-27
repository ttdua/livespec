import { describe, expect, test } from "bun:test";
import {
  formatChoice,
  parseChoice,
  type Choice,
} from "../../../apps/web/src/lib/features/requests/domain.ts";

describe("choice", () => {
  test("an option named changes stays an option", () => {
    expect(parseChoice("option:changes")).toEqual({ kind: "option", id: "changes" });
  });

  test("every choice round-trips", () => {
    const choices: Choice[] = [
      { kind: "option", id: "option:x" },
      { kind: "option", id: "own" },
      { kind: "own" },
      { kind: "changes" },
    ];

    expect(choices.map((c) => parseChoice(formatChoice(c)))).toEqual(choices);
    expect(formatChoice({ kind: "option", id: "option:x" })).toBe("option:option:x");
  });

  test("anything else is no choice", () => {
    expect(["", "option:", "x"].map(parseChoice)).toEqual([undefined, undefined, undefined]);
  });
});

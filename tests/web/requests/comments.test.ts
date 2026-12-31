import { describe, expect, test } from "bun:test";
import {
  commentLabel,
  earlierComments,
  lostComments,
  withComment,
  type EarlierRound,
} from "../../../apps/web/src/lib/features/requests/domain.ts";

const a = { target: "requirement/a", label: "Per-IP cap", text: "one" };
const b = { target: "requirement/b", label: "Burst", text: "two" };

describe("comments of a draft", () => {
  test("a comment replaces the one of its target in place", () => {
    expect(withComment([a, b], { ...a, text: "new" })).toEqual([{ ...a, text: "new" }, b]);
    expect(withComment([a], b)).toEqual([a, b]);
  });

  test("A blank comment is removed", () => {
    expect(withComment([a, b], { ...a, text: " \n" })).toEqual([b]);
    expect(withComment([], { ...a, text: "" })).toEqual([]);
  });

  test("Commented item is gone", () => {
    expect(lostComments([a, b], new Set([a.target]))).toEqual([b]);
  });

  test("a comment without a label reads Comment", () => {
    expect(commentLabel({})).toBe("Comment");
    expect(commentLabel(a)).toBe("Per-IP cap");
  });
});

describe("comments of earlier rounds", () => {
  const round = (n: number, comments: (typeof a)[]): EarlierRound => ({
    round: n,
    ask: "ask",
    whyNow: "why",
    evidence: [],
    options: [],
    outcome: { kind: "changes-requested", notes: "n", comments },
  });

  test("Earlier comment at its item", () => {
    const rounds = [round(1, [a, b]), round(2, [{ ...a, text: "again" }])];

    expect(earlierComments(rounds, a.target)).toEqual([
      { round: 1, text: "one" },
      { round: 2, text: "again" },
    ]);
    expect(earlierComments(rounds, "requirement/c")).toEqual([]);
  });
});

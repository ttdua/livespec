import { describe, expect, test } from "bun:test";
import { commentLines } from "../../src/domain/comments.ts";

describe("Inline comments", () => {
  test("a labelled comment reads as its label, target and text", () => {
    const comment = { target: "requirement/d-1", label: "Per-IP cap", text: "Name the limit" };
    expect(commentLines([comment])).toEqual(["Per-IP cap (requirement/d-1): Name the limit"]);
  });

  test("a comment without a label reads as its target and text", () => {
    const comment = { target: "requirement/d-1", text: "Name the limit" };
    expect(commentLines([comment])).toEqual(["requirement/d-1: Name the limit"]);
  });

  test("a comment written over several lines stays one line", () => {
    const comment = { target: "requirement/d-1", text: "Name the limit.\r\n\nAnd the window" };
    expect(commentLines([comment])).toEqual(["requirement/d-1: Name the limit. And the window"]);
  });
});

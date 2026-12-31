import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { approvalWords } from "../../src/domain/approval-words.ts";
import type { Brief } from "../../src/domain/shaping.ts";
import { proposed } from "./testkit.ts";

const brief: Brief = {
  decisions: [],
  changes: [proposed("rate-limit"), proposed("per-ip-cap")],
  amendments: [{ changeId: idOf("change", "add-login"), note: "also cover #12", covers: [] }],
};

describe("Words given with an approval", () => {
  test("Notes reach every change", () => {
    const words = approvalWords(brief, "Keep the X header", []);
    expect(words.everyChange).toEqual(["Keep the X header"]);
    expect(words.byIndex).toEqual([["Keep the X header"], ["Keep the X header"]]);
  });

  test("Comment reaches its change", () => {
    const comment = { target: "proposed/rate-limit", text: "Per route, please" };
    const words = approvalWords(brief, "Keep the X header", [comment]);
    expect(words.everyChange).toEqual(["Keep the X header"]);
    expect(words.byIndex).toEqual([
      ["Keep the X header", "Comment: Per route, please"],
      ["Keep the X header"],
    ]);
  });

  test("Approval without words", () => {
    const blank = { target: "proposed/rate-limit", text: " " };
    expect(approvalWords(brief, " \n ", [blank])).toEqual({ everyChange: [], byIndex: [[], []] });
  });

  test("No change to receive the notes", () => {
    const none: Brief = { decisions: [], changes: [], amendments: [], noChangeReason: "done" };
    expect(approvalWords(none, "Keep the X header", []).byIndex).toEqual([]);
  });

  test("a comment about no proposed change is treated as notes", () => {
    const comment = { target: "proposed/gone", label: "Gone", text: "Mind the header" };
    const words = approvalWords(brief, "", [comment]);
    expect(words.everyChange).toEqual(["Comment: Mind the header"]);
    expect(words.byIndex).toEqual([["Comment: Mind the header"], ["Comment: Mind the header"]]);
  });
});

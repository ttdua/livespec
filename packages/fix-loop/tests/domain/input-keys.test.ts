import { describe, expect, test } from "bun:test";
import { unitTaskId } from "../../src/domain/build.ts";
import { inputKeys } from "../../src/domain/input-keys.ts";
import { reviewTaskId, verifyTaskId } from "../../src/domain/review-dispatch.ts";
import { SESSION, UNIT, buildOf } from "../testing/builders.ts";

const round = { taskId: "unit:u-1:s-1", run: 2, round: 3 };

describe("input keys", () => {
  test.each([
    [inputKeys.unitTask(round), "fix-loop:task:unit:u-1:s-1:2:3"],
    [inputKeys.unitReminder(round, 0), "fix-loop:remind:unit:u-1:s-1:2:3"],
    [inputKeys.unitReminder(round, 1), "fix-loop:remind:unit:u-1:s-1:2:3:1"],
    [inputKeys.sentBack(round, 1), "fix-loop:sent-back:unit:u-1:s-1:2:3:1"],
    [inputKeys.reviewTask("review:s-1"), "fix-loop:task:review:s-1"],
    [inputKeys.reviewReminder("review:s-1"), "fix-loop:remind:review:s-1"],
    [inputKeys.end(buildOf({ run: 2 })), `fix-loop:end:${UNIT}:2`],
    [inputKeys.reviewEnd(SESSION), "fix-loop:review:s-1"],
    [inputKeys.question("q1"), "fix-loop:question:q1"],
    [inputKeys.note("n1"), "fix-loop:note:n1"],
  ])("%s", (key, expected) => {
    expect(key).toBe(expected);
  });
});

describe("task ids", () => {
  test("name the unit or the kind and the reserved session", () => {
    expect([unitTaskId(UNIT, SESSION), reviewTaskId(SESSION), verifyTaskId(SESSION)]).toEqual([
      "unit:u-1:s-1",
      "review:s-1",
      "verify:s-1",
    ]);
  });
});

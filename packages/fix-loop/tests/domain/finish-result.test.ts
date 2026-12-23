import { describe, expect, test } from "bun:test";
import {
  afterFinish,
  evidenceOnly,
  latestFailure,
  refusedFinish,
} from "../../src/domain/finish-result.ts";
import { loopReceipt, loopUnit } from "../testing/builders.ts";

const cannotRun = { outcome: "cannot-run" as const, reason: "no bun", outputTail: "" };
const green = { outcome: "green" as const, outputTail: "ok" };
const merged = loopReceipt({ run: green, merge: { sha: "m1" }, changeRun: cannotRun });

describe("afterFinish", () => {
  test.each([
    ["a green receipt", loopReceipt({ outcome: "green" }), "done", "green"],
    ["a green receipt of a stuck unit", loopReceipt({ outcome: "green" }), "stuck", "green"],
    ["a red receipt of a stuck unit", loopReceipt(), "stuck", "stuck"],
    ["a stuck unit whose change run could not run", merged, "stuck", "stuck"],
    ["a change run that could not run", merged, "ready", "verify-cannot-run"],
    ["any other red receipt", loopReceipt(), "ready", "next-round"],
  ] as const)("%s", (_name, receipt, unitStatus, expected) => {
    expect(afterFinish({ receipt, unitStatus })).toBe(expected);
  });
});

describe("refusedFinish", () => {
  const send = { unitClean: true, sentBack: 0 };
  test.each([
    ["no-commits", send, "send-back"],
    ["no-commits", { unitClean: true, sentBack: 2 }, "send-back"],
    ["no-commits", { unitClean: true, sentBack: 3 }, { halt: "finish-refused" }],
    ["missing-trailer", send, "send-back"],
    ["missing-trailer", { unitClean: true, sentBack: 3 }, { halt: "finish-refused" }],
    ["dirty-worktree", { unitClean: false, sentBack: 0 }, "send-back"],
    ["dirty-worktree", { unitClean: false, sentBack: 3 }, { halt: "finish-refused" }],
    ["dirty-worktree", send, { halt: "dirty-worktree" }],
    ["change-paused", send, "wait"],
    ["cancelled", send, "keep"],
    ["unit-changed", send, { stop: "unit-changed" }],
    ["workspace-failed", send, { halt: "workspace-failed" }],
  ] as const)("%s with %o", (code, facts, expected) => {
    expect(refusedFinish({ code, ...facts })).toEqual(expected);
  });
});

describe("evidenceOnly", () => {
  const unit = (receipt = merged) => loopUnit({ receipts: [receipt] });
  test("the change run of a merged finish could not run", () => {
    expect(evidenceOnly(unit())).toBe(true);
  });
  test.each([
    ["without a finish", loopUnit()],
    ["for another contract", loopUnit({ digest: "d2", receipts: [merged] })],
    ["after a red unit run", unit(loopReceipt({ merge: { sha: "m1" }, changeRun: cannotRun }))],
    ["after a conflict", unit(loopReceipt({ run: green, merge: { conflict: ["x.ts"] } }))],
    ["after a red change run", unit({ ...merged, changeRun: { outcome: "red", outputTail: "" } })],
    ["when a later finish exists", loopUnit({ receipts: [merged, loopReceipt({ seq: 2 })] })],
  ])("not %s", (_name, u) => {
    expect(evidenceOnly(u)).toBe(false);
  });
});

describe("latestFailure", () => {
  const of = (...receipts: ReturnType<typeof loopReceipt>[]) =>
    latestFailure(loopUnit({ receipts }));
  test("output of the unit run", () => {
    expect(of(loopReceipt())).toEqual({ kind: "output", text: "1 failing" });
  });
  test("paths of a refused merge", () => {
    expect(of(loopReceipt({ run: green, merge: { conflict: ["x.ts"] } }))).toEqual({
      kind: "conflict",
      paths: ["x.ts"],
    });
  });
  test("reason of a change run that never printed", () => {
    expect(of(merged)).toEqual({ kind: "output", text: "no bun" });
  });
  test("nothing without a finish or after a green one", () => {
    expect(of(loopReceipt({ kind: "start" }))).toBeUndefined();
    expect(of(loopReceipt({ outcome: "green" }))).toBeUndefined();
  });
});

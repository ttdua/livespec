import { describe, expect, test } from "bun:test";
import type { RequestKind } from "@livespec/contracts";
import { requestTrigger } from "../../src/domain/milestone.ts";
import { openRequest, rid } from "./testkit.ts";

const gates: RequestKind[] = ["define-gate", "plan-gate", "ship-gate", "shaping-review"];
const answers: RequestKind[] = ["stuck", "scope-decision"];
const silent: RequestKind[] = ["question", "amendment", "new-dependency"];

describe("requestTrigger", () => {
  test.each(gates)("%s carries gate for both outcomes", (kind) => {
    const r = openRequest({ kind });
    const gate = { kind: "gate" as const, id: `request:${rid}:round:2` };
    expect(requestTrigger(r, 2, "answered")).toEqual(gate);
    expect(requestTrigger(r, 2, "changes-requested")).toEqual(gate);
  });
  test.each(answers)("%s carries answer only when answered", (kind) => {
    const r = openRequest({ kind });
    expect(requestTrigger(r, 1, "answered")).toEqual({
      kind: "answer" as const,
      id: `request:${rid}:answer`,
    });
    expect(requestTrigger(r, 1, "changes-requested")).toBeUndefined();
  });
  test.each(silent)("%s carries no trigger", (kind) => {
    const r = openRequest({ kind });
    expect(requestTrigger(r, 1, "answered")).toBeUndefined();
    expect(requestTrigger(r, 1, "changes-requested")).toBeUndefined();
  });
});

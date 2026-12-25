import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { approvalUse } from "../../src/domain/approval-use.ts";
import type { Shipment } from "../../src/domain/shipment.ts";

const STORED = idOf("request", "gate-1");
const NEW = idOf("request", "gate-2");

const inStage = (stage: Shipment["stage"]) =>
  ({ stage, requestId: STORED, version: 1 }) as unknown as Shipment;

test("a change without a shipment publishes its approval", () => {
  expect(approvalUse(undefined, NEW)).toEqual({ kind: "publish" });
});

test.each([
  ["publishing", "publish", "publish"],
  ["open", "publish", "none"],
  ["merging", "store", "none"],
  ["landing", "store", "none"],
  ["unrecorded", "compare-head", "if-overtaken"],
  ["merged", "none", "none"],
  ["abandoned", "none", "none"],
] as const)("%s: a new approval is %s, the stored one %s", (stage, forNew, forStored) => {
  expect(approvalUse(inStage(stage), NEW).kind).toBe(forNew);
  expect(approvalUse(inStage(stage), STORED).kind).toBe(forStored);
});

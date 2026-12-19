import { expect, test } from "bun:test";
import {
  phaseLabel,
  phaseOrder,
  pinnedVersionIds,
  type PinnedFlow,
} from "../../../apps/web/src/lib/features/board/domain/phase-order.ts";
import { changeRow } from "./support.ts";

const flow = (id: string, number: number, phaseIds: string[]): PinnedFlow => ({
  id,
  number,
  phaseIds,
});

const started = (name: string, phaseId: string, versionId: string) =>
  changeRow(name, { stage: "started", kind: "build", phaseId, versionId }, "running");

test("phaseLabel title-cases the id parts", () => {
  expect(phaseLabel("define")).toBe("Define");
  expect(phaseLabel("review-1")).toBe("Review 1");
  expect(phaseLabel("code_review")).toBe("Code Review");
  expect(phaseLabel("review--2")).toBe("Review 2");
  expect(phaseLabel("-")).toBe("-");
});

test("no started rows give no order", () => {
  expect(phaseOrder([], [flow("v1", 1, ["define", "build"])])).toEqual([]);
});

test("the newest readable version sets the order", () => {
  const rows = [started("a", "define", "v1"), started("b", "review-2", "v2")];
  expect(
    phaseOrder(rows, [
      flow("v1", 1, ["define", "build", "ship"]),
      flow("v2", 2, ["define", "build", "review-1", "review-2", "ship"]),
    ]),
  ).toEqual(["define", "build", "review-1", "review-2", "ship"]);
});

test("an id only in an older version keeps its place", () => {
  const rows = [started("a", "audit", "v1")];
  expect(
    phaseOrder(rows, [
      flow("v1", 1, ["define", "build", "audit", "ship"]),
      flow("v2", 2, ["define", "build", "ship"]),
    ]),
  ).toEqual(["define", "build", "audit", "ship"]);
});

test("several ids only in an older version keep their order", () => {
  const rows = [started("a", "sign-off", "v1")];
  expect(
    phaseOrder(rows, [
      flow("v1", 1, ["define", "build", "audit", "sign-off", "ship"]),
      flow("v2", 2, ["define", "build", "ship"]),
    ]),
  ).toEqual(["define", "build", "audit", "sign-off", "ship"]);
});

test("an older-only first id goes to the front", () => {
  const rows = [started("a", "triage", "v1")];
  expect(
    phaseOrder(rows, [flow("v1", 1, ["triage", "define"]), flow("v2", 2, ["define"])]),
  ).toEqual(["triage", "define"]);
});

test("an unreadable newest version does not set the order", () => {
  const rows = [started("a", "ship", "v3"), started("b", "build", "v1")];
  expect(phaseOrder(rows, [flow("v1", 1, ["define", "build", "ship"])])).toEqual([
    "define",
    "build",
    "ship",
  ]);
});

test("ids of unreadable versions are appended sorted by id", () => {
  const rows = [
    started("a", "legacy", "v9"),
    started("b", "alpha", "v9"),
    started("c", "build", "v1"),
  ];
  expect(phaseOrder(rows, [flow("v1", 1, ["define", "build"])])).toEqual([
    "define",
    "build",
    "alpha",
    "legacy",
  ]);
});

test("a closed row pinned to a newer version does not set the order", () => {
  const rows = [
    changeRow("closed-one", { stage: "closed", outcome: "merged", versionId: "v2" }, "done"),
    started("started-one", "build", "v1"),
    changeRow(
      "started-ship",
      { stage: "started", kind: "ship", phaseId: "ship", versionId: "v1" },
      "running",
    ),
  ];
  expect(
    phaseOrder(rows, [flow("v1", 1, ["build", "ship"]), flow("v2", 2, ["ship", "build"])]),
  ).toEqual(["build", "ship"]);
});

test("pinnedVersionIds lists the distinct versions of started rows in first-seen order", () => {
  const rows = [
    started("a", "build", "v2"),
    started("b", "build", "v2"),
    started("c", "build", "v1"),
    changeRow("d", { stage: "closed", outcome: "merged", versionId: "v0" }, "running"),
    changeRow("e", { stage: "not-started" }, "running"),
  ];
  expect(pinnedVersionIds(rows)).toEqual(["v2", "v1"]);
});

test("pinnedVersionIds is empty without a started row", () => {
  expect(pinnedVersionIds([changeRow("e", { stage: "not-started" }, "running")])).toEqual([]);
});

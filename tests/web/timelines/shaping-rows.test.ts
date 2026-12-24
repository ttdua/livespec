import { expect, test } from "bun:test";
import type { ShapingStepKind } from "@livespec/shapings";
import { shapingRows } from "../../../apps/web/src/lib/features/timelines/domain.ts";
import { at, requestOf, shapingId, shapingOf, shapingSteps } from "./support.ts";

test("Request-changes round is a new row", () => {
  const steps = shapingSteps(
    ["brief-submitted", { detail: "rq1" }],
    ["changes-requested", { actor: "user", detail: "split the cap" }],
    ["brief-submitted", { round: 2, detail: "rq2" }],
  );
  const rows = shapingRows(shapingOf({ round: 2 }), steps, []);
  expect(rows.map((r) => [r.title, r.iteration, r.note, r.actor])).toEqual([
    ["Brief submitted", 1, undefined, "agent"],
    ["Changes requested", 1, "split the cap", "you"],
    ["Brief submitted (2)", 2, undefined, "agent"],
  ]);
  expect(rows.map((r) => r.final)).toEqual([true, true, false]);
});

test("every step kind has a title and its note", () => {
  const all: Record<ShapingStepKind, [string, string | undefined, string | undefined]> = {
    opened: ["Opened", undefined, undefined],
    activated: ["Activated", undefined, undefined],
    "sources-added": ["Sources added", "2", "2 sources"],
    "related-issues-recorded": ["Related issues recorded", "1", "1 issue"],
    "findings-recorded": ["Findings recorded", "3", "3 findings"],
    "brief-submitted": ["Brief submitted", "rq1", undefined],
    progress: ["Progress", "surveyed the rate limiter", "surveyed the rate limiter"],
    "changes-requested": ["Changes requested", "split", "split"],
    approved: ["Approved", undefined, undefined],
    declined: ["Declined", "not now", "not now"],
  };
  for (const [kind, [title, detail, note]] of Object.entries(all)) {
    const steps = shapingSteps([kind as ShapingStepKind, detail === undefined ? {} : { detail }]);
    expect(shapingRows(shapingOf(), steps, [])).toMatchObject([
      { key: "s1", kind: "shaping", title, at: at(1).toISOString() },
    ]);
    expect(shapingRows(shapingOf(), steps, [])[0]?.note).toBe(note);
  }
});

test("a review nests under its brief and a question under the row before it", () => {
  const subject = { kind: "shaping", shapingId } as const;
  const steps = shapingSteps(["opened"], ["brief-submitted", { detail: "rq1" }], ["progress"]);
  const rows = shapingRows(shapingOf(), steps, [
    requestOf("rq1", 9, { kind: "shaping-review", subject }),
    requestOf("rq2", 1.5, { subject, state: "withdrawn" }),
    requestOf("rq3", 0, { subject, state: "withdrawn" }),
  ]);
  expect(rows.map((r) => r.children.map((c) => c.key))).toEqual([
    ["q~rq3", "q~rq2"],
    ["q~rq1"],
    [],
  ]);
  expect(rows.map((r) => r.waiting)).toEqual([false, true, false]);
});

test("each round shows its review once, on the row of its brief", () => {
  const subject = { kind: "shaping", shapingId } as const;
  const steps = shapingSteps(
    ["brief-submitted", { detail: "rq1" }],
    ["changes-requested", { actor: "user", detail: "split the cap" }],
    ["brief-submitted", { round: 2, detail: "rq2" }],
  );
  const rows = shapingRows(shapingOf({ round: 2 }), steps, [
    requestOf("rq1", 1, { kind: "shaping-review", subject, state: "changes-requested" }),
    requestOf("rq2", 3, { kind: "shaping-review", subject }),
  ]);
  expect(rows.map((r) => [r.title, r.waiting, r.children.map((c) => c.key)])).toEqual([
    ["Brief submitted", false, ["q~rq1"]],
    ["Changes requested", false, []],
    ["Brief submitted (2)", true, ["q~rq2"]],
  ]);
  expect(rows[0]?.children[0]).toMatchObject({
    title: "Shaping review",
    outcome: "returned",
    note: "Changes requested",
    actor: "livespec",
    at: at(1).toISOString(),
    waiting: false,
    final: true,
  });
});

test("a closed Shaping has only final rows", () => {
  const steps = shapingSteps(["brief-submitted", { detail: "rq1" }], ["declined"]);
  const closed = shapingOf({ state: { stage: "declined", closedAt: at(3), reason: "no" } });
  expect(shapingRows(closed, steps, []).every((r) => r.final)).toBe(true);
});

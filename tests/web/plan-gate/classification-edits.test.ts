import { describe, expect, test } from "bun:test";
import {
  editOf,
  reportOf,
  withEdit,
} from "../../../apps/web/src/lib/features/plan-gate/domain/classification-edits.ts";
import { shownUnit } from "./plans.ts";

const form = shownUnit("form", { tags: ["frontend"], inferred: ["frontend"] });
const api = shownUnit("api");
const units = [api, form];

const stored = (over: Record<string, unknown> = {}) => ({
  unit: form.id,
  difficulty: "high",
  tags: ["frontend"],
  buildMode: "subagent",
  ...over,
});

describe("classification edits", () => {
  test("Edit and approve: the proposal holds the changed units only", () => {
    const edits = withEdit(units, undefined, form, { difficulty: "high", buildMode: "inline" });

    const { approval } = reportOf(units, edits, undefined);

    expect(JSON.parse(approval?.proposal ?? "null")).toEqual([stored({ buildMode: "inline" })]);
  });

  test("nothing changed sends nothing", () => {
    const back = withEdit(units, [stored()], form, { difficulty: "low" });

    expect(back).toBeUndefined();
    expect(reportOf(units, back, undefined)).toEqual({
      approval: { proposal: "" },
      changesComments: [],
    });
  });

  test("Edited unit is gone", () => {
    const gone = stored({ unit: "u-gone" });
    const odd = [{ unit: api.id, difficulty: "huge" }, null, "text"];

    const { approval } = reportOf(units, [gone, ...odd, stored()], undefined);

    expect(JSON.parse(approval?.proposal ?? "null")).toEqual([stored()]);
    expect(editOf([gone, ...odd], api)).toEqual({
      unit: api.id,
      difficulty: "low",
      tags: [],
      buildMode: "subagent",
    });
    expect(reportOf(units, { not: "a list" }, undefined).approval).toEqual({ proposal: "" });
  });

  test("Inferred tag stays: a draft older than the plan gets the new inferred tag", () => {
    const grown = shownUnit("form", { tags: ["frontend", "data"], inferred: ["frontend", "data"] });

    const edits = [stored({ tags: ["security-review"] })];

    expect(editOf(edits, grown).tags).toContain("data");
    expect(editOf(edits, grown).tags).toContain("frontend");
    const { approval } = reportOf([grown], edits, undefined);
    expect(approval?.proposal).toContain('"data"');
  });

  test("Edits with Request changes: a comment on each changed unit", () => {
    const { changesComments } = reportOf(units, [stored()], undefined);

    expect(changesComments).toEqual([
      { target: "unit/u-form", label: "form", text: "Difficulty: high" },
    ]);
  });

  test("Edits with Request changes: one comment for each changed field", () => {
    const { changesComments } = reportOf(units, [stored({ buildMode: "inline" })], undefined);

    expect(changesComments?.map(({ text }) => text)).toEqual([
      "Difficulty: high",
      "Build mode: inline",
    ]);
  });

  test("Plan changed for the worse: an issue blocks the approval, not the comments", () => {
    const report = reportOf(units, [stored()], "Fix it first.");

    expect(report.approval).toEqual({ blocked: "Fix it first." });
    expect(report.changesComments).toHaveLength(1);
  });
});

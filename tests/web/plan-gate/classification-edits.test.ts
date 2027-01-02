import { describe, expect, test } from "bun:test";
import {
  editOf,
  proposerOf,
  reportOf,
  withEdit,
} from "../../../apps/web/src/lib/features/plan-gate/domain/classification-edits.ts";
import { shownUnit } from "./plans.ts";

const form = shownUnit("form", { tags: ["frontend"], inferred: ["frontend"] });
const api = shownUnit("api");
const units = [api, form];

/** A unit of the plan as sent: every value. */
const sent = (over: Record<string, unknown> = {}) => ({
  unit: form.id,
  difficulty: "low",
  tags: ["frontend"],
  buildMode: "subagent",
  ...over,
});

describe("classification edits", () => {
  test("Edit and approve: the proposal holds the changed units only", () => {
    const edits = withEdit(units, undefined, form, { difficulty: "high", buildMode: "inline" });

    const { approval } = reportOf(units, edits, undefined);

    expect(JSON.parse(approval?.proposal ?? "null")).toEqual([
      sent({ difficulty: "high", buildMode: "inline" }),
    ]);
  });

  test("nothing changed sends nothing", () => {
    const back = withEdit(units, [{ unit: form.id, difficulty: "high" }], form, {
      difficulty: "low",
    });

    expect(back).toBeUndefined();
    expect(reportOf(units, back, undefined)).toEqual({
      approval: { proposal: "" },
      changesComments: [],
    });
  });

  test("Edit and approve: a rewritten plan keeps only what the user changed", () => {
    const edits = withEdit(units, undefined, form, { difficulty: "high" });
    const rewritten = shownUnit("form", {
      tags: ["frontend", "data"],
      inferred: ["frontend", "data"],
      buildMode: "inline",
    });

    const { approval, changesComments } = reportOf([api, rewritten], edits, undefined);

    expect(edits).toEqual([{ unit: form.id, difficulty: "high" }]);
    expect(JSON.parse(approval?.proposal ?? "null")).toEqual([
      sent({ difficulty: "high", tags: ["frontend", "data"], buildMode: "inline" }),
    ]);
    expect(changesComments?.map(({ text }) => text)).toEqual(["Difficulty: high"]);
  });

  test("Edit and approve: an edited build mode is proposed by the user", () => {
    const kept = editOf([{ unit: form.id, difficulty: "high" }], form);

    expect(proposerOf(form, kept)).toBe("main-agent");
    expect(proposerOf(form, { ...kept, buildMode: "inline" })).toBe("user");
  });

  test("a field set back to the stored value is no edit", () => {
    const both = withEdit(units, undefined, form, { difficulty: "high", buildMode: "inline" });

    const back = withEdit(units, both, form, { buildMode: "subagent" });

    expect(back).toEqual([{ unit: form.id, difficulty: "high" }]);
  });

  test("the draft holds no inferred tag", () => {
    const edits = withEdit(units, undefined, form, { tags: ["frontend", "data"] });

    expect(edits).toEqual([{ unit: form.id, added: ["data"] }]);
  });

  test("Edited unit is gone", () => {
    const gone = { unit: "u-gone", difficulty: "high" };
    const odd = [{ unit: api.id, difficulty: "huge" }, null, "text"];

    const { approval } = reportOf(
      units,
      [gone, ...odd, { unit: form.id, difficulty: "high" }],
      undefined,
    );

    expect(JSON.parse(approval?.proposal ?? "null")).toEqual([sent({ difficulty: "high" })]);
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

    const edits = [{ unit: form.id, added: ["security-review"] }];

    expect(editOf(edits, grown).tags).toContain("data");
    expect(editOf(edits, grown).tags).toContain("frontend");
    const { approval } = reportOf([grown], edits, undefined);
    expect(approval?.proposal).toContain('"data"');
  });

  test("Tag added by the user survives a rewrite that adds another tag", () => {
    const edits = withEdit(units, undefined, form, { tags: ["frontend", "data"] });
    const rewritten = shownUnit("form", {
      tags: ["frontend", "security-review"],
      inferred: ["frontend", "security-review"],
    });

    const { approval } = reportOf([api, rewritten], edits, undefined);

    expect(JSON.parse(approval?.proposal ?? "null")).toEqual([
      sent({ tags: ["frontend", "security-review", "data"] }),
    ]);
  });

  test("Tag added by the user is sent once when a rewrite has added it too", () => {
    const edits = withEdit(units, undefined, form, {
      tags: ["frontend", "data"],
      difficulty: "high",
    });
    const rewritten = shownUnit("form", { tags: ["frontend", "data"], inferred: ["frontend"] });

    const { approval } = reportOf([api, rewritten], edits, undefined);

    expect(JSON.parse(approval?.proposal ?? "null")).toEqual([
      sent({ difficulty: "high", tags: ["frontend", "data"] }),
    ]);
  });

  test("Tag removed by the user stays removed after a rewrite that still has it", () => {
    const tagged = shownUnit("form", { tags: ["frontend", "data"], inferred: ["frontend"] });
    const edits = withEdit([api, tagged], undefined, tagged, { tags: ["frontend"] });
    const rewritten = shownUnit("form", {
      tags: ["frontend", "data", "security-review"],
      inferred: ["frontend", "security-review"],
    });

    const { approval } = reportOf([api, rewritten], edits, undefined);

    expect(JSON.parse(approval?.proposal ?? "null")).toEqual([
      sent({ tags: ["frontend", "security-review"] }),
    ]);
  });

  test("Tag inferred at the edit and later only stored stays", () => {
    const inferredAtEdit = shownUnit("form", {
      tags: ["frontend", "data"],
      inferred: ["frontend", "data"],
    });
    const edits = withEdit([api, inferredAtEdit], undefined, inferredAtEdit, {
      tags: ["frontend", "data", "security-review"],
    });
    const rewritten = shownUnit("form", {
      tags: ["frontend", "data"],
      inferred: ["frontend"],
    });

    const { approval } = reportOf([api, rewritten], edits, undefined);

    expect(JSON.parse(approval?.proposal ?? "null")).toEqual([
      sent({ tags: ["frontend", "data", "security-review"] }),
    ]);
  });

  test("Tag added and then removed by the user leaves no edit", () => {
    const added = withEdit(units, undefined, form, { tags: ["frontend", "data"] });

    expect(withEdit(units, added, form, { tags: ["frontend"] })).toBeUndefined();
  });

  test("Edits with Request changes: a comment on each changed unit", () => {
    const { changesComments } = reportOf(units, [{ unit: form.id, difficulty: "high" }], undefined);

    expect(changesComments).toEqual([
      { target: "unit/u-form", label: "form", text: "Difficulty: high" },
    ]);
  });

  test("Edits with Request changes: one comment for each changed field", () => {
    const { changesComments } = reportOf(
      units,
      [{ unit: form.id, difficulty: "high", buildMode: "inline" }],
      undefined,
    );

    expect(changesComments?.map(({ text }) => text)).toEqual([
      "Difficulty: high",
      "Build mode: inline",
    ]);
  });

  test("Plan changed for the worse: an issue blocks the approval, not the comments", () => {
    const report = reportOf(units, [{ unit: form.id, difficulty: "high" }], "Fix it first.");

    expect(report.approval).toEqual({ blocked: "Fix it first." });
    expect(report.changesComments).toHaveLength(1);
  });
});

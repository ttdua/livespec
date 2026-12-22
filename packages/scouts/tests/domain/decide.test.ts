import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { decideAbandon, decideRecord, decideSubmit } from "../../src/domain/decide.ts";
import { newSurvey, type Survey } from "../../src/domain/survey.ts";

const T0 = new Date("2026-12-25T10:00:00Z");
const T1 = new Date("2026-12-25T11:00:00Z");

const open = (): Survey =>
  newSurvey(
    {
      id: idOf("session", "s-9"),
      taskId: "shaping:sh-1:scout:s-9",
      projectId: idOf("project", "prj-1"),
      subject: { kind: "shaping", shapingId: idOf("shaping", "sh-1") },
      dispatcher: idOf("session", "s-1"),
      task: "find callers",
    },
    T0,
  );

const valid = {
  text: "three callers",
  files: [{ path: "a.ts" }],
  evidence: [{ kind: "link", url: "u" }],
};
const blank = { ...valid, text: " " };

const submitted = (): Survey => {
  const r = decideSubmit(open(), { summary: "done", openPoints: [] }, T1);
  if (!r.ok) throw new Error("unexpected");
  return r.value;
};
const abandoned = (): Survey => {
  const s = decideAbandon(open(), T1);
  if (s === undefined) throw new Error("unexpected");
  return s;
};

describe("decideRecord", () => {
  test("Mixed batch stores the valid item and rejects the blank one", () => {
    const r = decideRecord(open(), [valid, blank], T1);
    if (!r.ok) throw new Error("unexpected");
    expect(r.value.outcome.recorded).toEqual([0]);
    expect(r.value.outcome.rejected.map((x) => [x.index, x.issues.map((i) => i.path)])).toEqual([
      [1, ["text"]],
    ]);
    expect(r.value.survey?.findings).toHaveLength(1);
    expect(r.value.survey?.findings[0]).toMatchObject({
      seq: 0,
      recordedAt: T1,
      text: "three callers",
    });
    expect(r.value.survey?.version).toBe(2);
  });

  test("findings continue after the earlier ones", () => {
    const first = decideRecord(open(), [valid], T1);
    if (!first.ok || first.value.survey === undefined) throw new Error("unexpected");
    const second = decideRecord(first.value.survey, [valid], T1);
    if (!second.ok) throw new Error("unexpected");
    expect(second.value.survey?.findings.map((f) => f.seq)).toEqual([0, 1]);
  });

  test("all rejected writes nothing", () => {
    const r = decideRecord(open(), [blank], T1);
    if (!r.ok) throw new Error("unexpected");
    expect(r.value.survey).toBeUndefined();
    expect(r.value.outcome.recorded).toEqual([]);
  });

  test("a submitted survey refuses", () => {
    const r = decideRecord(submitted(), [valid], T1);
    expect(r).toMatchObject({ ok: false, error: { code: "survey-closed" } });
  });
});

describe("decideSubmit", () => {
  test("open becomes submitted at the clock time", () => {
    const s = submitted();
    expect(s.state).toEqual({
      kind: "submitted",
      result: { summary: "done", openPoints: [] },
      closedAt: T1,
    });
    expect(s.version).toBe(2);
  });

  test("submitted and abandoned refuse", () => {
    for (const s of [submitted(), abandoned()]) {
      expect(decideSubmit(s, { summary: "x", openPoints: [] }, T1)).toMatchObject({
        ok: false,
        error: { code: "survey-closed" },
      });
    }
  });

  test("a blank summary is invalid-result naming summary", () => {
    const r = decideSubmit(open(), { summary: "   ", openPoints: [] }, T1);
    if (r.ok) throw new Error("expected refusal");
    expect(r.error.code).toBe("invalid-result");
    expect(r.error.message).toContain("summary");
  });
});

describe("decideAbandon", () => {
  test("open becomes abandoned keeping its findings", () => {
    const rec = decideRecord(open(), [valid], T1);
    if (!rec.ok || rec.value.survey === undefined) throw new Error("unexpected");
    const s = decideAbandon(rec.value.survey, T1);
    expect(s?.state).toEqual({ kind: "abandoned", closedAt: T1 });
    expect(s?.findings).toHaveLength(1);
    expect(s?.version).toBe(3);
  });

  test("a closed survey is left alone", () => {
    expect(decideAbandon(submitted(), T1)).toBeUndefined();
    expect(decideAbandon(abandoned(), T1)).toBeUndefined();
  });
});

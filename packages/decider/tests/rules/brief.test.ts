import { describe, expect, test } from "bun:test";
import type { WorkBrief } from "@livespec/contracts";
import {
  boundWorkBrief,
  WORK_BRIEF_MAX_CHARS,
  workBrief,
  type WorkBriefSource,
} from "../../src/rules/brief.ts";

const changeMain = (over: Partial<Extract<WorkBriefSource, { kind: "change-main" }>> = {}) =>
  ({
    kind: "change-main",
    name: "add-login",
    summary: "Add login",
    references: ["#12"],
    notes: [],
    ...over,
  }) satisfies WorkBriefSource;

const implementer = (fixRound: number): WorkBriefSource => ({
  kind: "implementer",
  title: "T",
  description: "D",
  acceptance: [],
  files: [],
  fixRound,
  lastFailure: "boom",
});

const reviewer = (files: number, lines: number): WorkBriefSource => ({
  kind: "reviewer",
  diff: { files, lines },
  summary: "",
});

describe("workBrief", () => {
  test("Change main brief", () => {
    expect(workBrief(changeMain())).toEqual({
      kind: "change-main",
      name: "add-login",
      summary: "Add login",
      references: ["#12"],
    });
  });

  test("Last failure only on a fix round", () => {
    expect("lastFailure" in workBrief(implementer(1))).toBe(false);
    expect(workBrief(implementer(2))).toMatchObject({ lastFailure: "boom" });
  });

  test("Diff size as words", () => {
    expect(workBrief(reviewer(3, 40))).toEqual({
      kind: "reviewer",
      diff: { files: "small", lines: "small" },
    });
  });

  test("Diff size boundaries", () => {
    expect(workBrief(reviewer(20, 500))).toMatchObject({
      diff: { files: "medium", lines: "medium" },
    });
    expect(workBrief(reviewer(6, 101))).toMatchObject({
      diff: { files: "medium", lines: "medium" },
    });
  });

  test("Large diff", () => {
    expect(workBrief(reviewer(30, 2000))).toMatchObject({
      diff: { files: "large", lines: "large" },
    });
  });

  test("Reviewer keeps persona", () => {
    expect(
      workBrief({ kind: "reviewer", persona: "ui", diff: { files: 1, lines: 1 }, summary: "" }),
    ).toMatchObject({ persona: "ui" });
  });

  test("All fields empty is only the kind", () => {
    expect(workBrief(changeMain({ name: "", summary: "", references: [] }))).toEqual({
      kind: "change-main",
    });
    expect(workBrief({ kind: "verifier", target: "", scope: "" })).toEqual({ kind: "verifier" });
    expect(workBrief({ kind: "scout", question: "", scope: "" })).toEqual({ kind: "scout" });
  });

  test("Shaping sources are bounded and kept", () => {
    const brief = workBrief({
      kind: "shaping",
      title: "t",
      sources: [{ title: "s", body: "b".repeat(2500) }],
      related: [],
    });
    expect(brief).toMatchObject({ truncated: true });
    expect("related" in brief).toBe(false);
    if (brief.kind !== "shaping") throw new Error("expected a shaping brief");
    const [source] = brief.sources ?? [];
    expect(source?.title).toBe("s");
    expect(source?.body.length).toBe(2000);
    expect(source?.body.endsWith("…")).toBe(true);
  });

  test("Long summary is cut", () => {
    const brief = workBrief(changeMain({ summary: "x".repeat(9000) }));
    expect(brief).toMatchObject({ truncated: true });
    const summary = (brief as { summary: string }).summary;
    expect(summary.length).toBe(2000);
    expect(summary.endsWith("…")).toBe(true);
  });

  test("Lowest priority dropped first", () => {
    const brief = workBrief(
      changeMain({
        summary: "s".repeat(1500),
        notes: Array.from({ length: 20 }, () => "n".repeat(300)),
      }),
    );
    expect("notes" in brief).toBe(false);
    expect(brief).toMatchObject({ name: "add-login", truncated: true });
    expect((brief as { summary: string }).summary.length).toBe(1500);
    expect(JSON.stringify(brief).length).toBeLessThanOrEqual(WORK_BRIEF_MAX_CHARS);
  });

  test("Long list keeps its first items", () => {
    const references = Array.from({ length: 30 }, (_, i) => `#${i}`);
    const brief = workBrief(changeMain({ references }));
    expect((brief as unknown as { references: string[] }).references).toEqual(
      references.slice(0, 20),
    );
    expect(brief).toMatchObject({ truncated: true });
  });

  test("Cut never ends inside a surrogate pair", () => {
    const brief = workBrief(changeMain({ summary: "😀".repeat(3000) }));
    const summary = (brief as { summary: string }).summary;
    expect(summary.length).toBeLessThanOrEqual(2000);
    expect(summary.endsWith("…")).toBe(true);
    expect(summary.isWellFormed()).toBe(true);
  });

  test("Fields per kind", () => {
    const filled: [WorkBriefSource, string[]][] = [
      [
        { kind: "change-main", name: "n", summary: "s", references: ["r"], notes: ["x"] },
        ["name", "summary", "references", "notes"],
      ],
      [
        {
          kind: "shaping",
          title: "t",
          sources: [{ title: "s", body: "b" }],
          related: ["r"],
        },
        ["title", "sources", "related"],
      ],
      [
        {
          kind: "implementer",
          title: "t",
          description: "d",
          acceptance: ["a"],
          files: ["f"],
          fixRound: 2,
          lastFailure: "boom",
        },
        ["title", "description", "lastFailure", "acceptance", "files"],
      ],
      [
        { kind: "reviewer", persona: "ui", diff: { files: 1, lines: 1 }, summary: "s" },
        ["persona", "diff", "summary"],
      ],
      [{ kind: "verifier", target: "t", scope: "s" }, ["target", "scope"]],
      [{ kind: "scout", question: "q", scope: "s" }, ["question", "scope"]],
    ];
    for (const [source, fields] of filled) {
      expect(Object.keys(workBrief(source))).toEqual(["kind", ...fields]);
    }
  });

  test("Short text is cut to 300", () => {
    const brief = workBrief(changeMain({ name: "n".repeat(400) }));
    expect((brief as { name: string }).name.length).toBe(300);
  });
});

describe("boundWorkBrief", () => {
  test("Brief within the bounds is unchanged", () => {
    const brief: WorkBrief = { kind: "change-main", name: "a", summary: "b" };
    expect(boundWorkBrief(brief)).toBe(brief);
  });

  test("JSON of exactly 4000 characters is untouched", () => {
    const refs = Array.from({ length: 13 }, () => "r".repeat(300));
    const base: WorkBrief = { kind: "change-main", references: [...refs, ""] };
    const pad = WORK_BRIEF_MAX_CHARS - JSON.stringify(base).length;
    const brief: WorkBrief = { kind: "change-main", references: [...refs, "p".repeat(pad)] };
    expect(JSON.stringify(brief).length).toBe(WORK_BRIEF_MAX_CHARS);
    expect(boundWorkBrief(brief)).toBe(brief);
  });

  test("Mark counts toward the bound", () => {
    const make = (pad: number): WorkBrief => ({
      kind: "change-main",
      summary: "s".repeat(2000),
      references: [...Array.from({ length: 5 }, () => "r".repeat(300)), "p".repeat(pad)],
      notes: Array.from({ length: 21 }, () => "x"),
    });
    const pad = 3995 - JSON.stringify(make(0)).length;
    expect(pad).toBeGreaterThan(0);
    const brief = make(pad);
    expect(JSON.stringify(brief).length).toBe(3995);
    const bounded = boundWorkBrief(brief);
    expect(bounded).toMatchObject({ truncated: true });
    expect(JSON.stringify(bounded).length).toBeLessThanOrEqual(WORK_BRIEF_MAX_CHARS);
  });

  test("Given brief is bounded", () => {
    const bounded = boundWorkBrief({ kind: "change-main", summary: "x".repeat(6000) });
    expect((bounded as { summary: string }).summary.length).toBe(2000);
    expect(bounded).toMatchObject({ truncated: true });
  });
});

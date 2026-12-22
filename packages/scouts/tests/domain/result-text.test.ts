import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { resultInputText } from "../../src/domain/result-text.ts";
import type { Survey } from "../../src/domain/survey.ts";

const finding = { text: "f", files: [{ path: "a" }], evidence: [], recordedAt: new Date(0) };
const base: Survey = {
  id: idOf("session", "s-9"),
  taskId: "t",
  projectId: idOf("project", "p"),
  subject: { kind: "change", changeId: idOf("change", "c") },
  dispatcher: idOf("session", "s-1"),
  task: "x",
  findings: [
    { ...finding, seq: 0 },
    { ...finding, seq: 1 },
  ],
  state: { kind: "open" },
  version: 3,
  openedAt: new Date(0),
};
const render = (b: { source: string; content: string }) => `[${b.source}]\n${b.content}\n[/]`;

describe("resultInputText", () => {
  test("submitted: header then one scout-result block", () => {
    const text = resultInputText(
      {
        ...base,
        state: {
          kind: "submitted",
          result: { summary: "three callers", openPoints: ["a?", "b?"] },
          closedAt: new Date(1),
        },
      },
      render,
    );
    expect(text).toBe(
      "Scout result ref:session/s-9@3 (submitted, 2 findings)\n[scout-result]\nthree callers\n- a?\n- b?\n[/]",
    );
  });

  test("submitted without open points has the summary only", () => {
    const text = resultInputText(
      {
        ...base,
        state: {
          kind: "submitted",
          result: { summary: "s", openPoints: [] },
          closedAt: new Date(1),
        },
      },
      render,
    );
    expect(text.endsWith("[scout-result]\ns\n[/]")).toBe(true);
  });

  test("abandoned: header then the stop line, singular finding", () => {
    const text = resultInputText(
      {
        ...base,
        findings: [{ ...finding, seq: 0 }],
        state: { kind: "abandoned", closedAt: new Date(1) },
      },
      render,
    );
    expect(text).toBe(
      "Scout result ref:session/s-9@3 (abandoned, 1 finding)\nThe scout stopped without a result.",
    );
  });

  test("an open survey has no body", () => {
    expect(resultInputText(base, render)).toBe("Scout result ref:session/s-9@3 (open, 2 findings)");
  });
});

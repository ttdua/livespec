import { describe, expect, test } from "bun:test";
import { LABELS } from "../../src/labels.ts";
import type { PhaseContext } from "../../src/phase/phase-section.ts";
import { renderTaskPacket, type TaskPacketRequest } from "../../src/task/render-task-packet.ts";

const phase: PhaseContext = {
  phase: {
    id: "review",
    kind: "review",
    gate: "human",
    checks: ["lint"],
    fragments: { reviewer: "rn" },
  },
  iteration: 1,
  packRepo: "addyosmani/agent-skills",
  role: "reviewer",
  skills: [{ name: "code-review", path: "/r/SKILL.md", required: true }],
};

function req(over: Partial<TaskPacketRequest> = {}): TaskPacketRequest {
  return { phase, goal: "g", facts: [], doneWhen: "d", data: [], ...over };
}

function bare(over: Partial<Omit<TaskPacketRequest, "phase">> = {}): TaskPacketRequest {
  return { goal: "g", facts: [], doneWhen: "d", data: [], ...over };
}

function render(r: TaskPacketRequest): string {
  const x = renderTaskPacket(r);
  if (!x.ok) throw new Error(JSON.stringify(x.error.details.issues));
  return x.value;
}

function issuePaths(r: TaskPacketRequest): string[] {
  const x = renderTaskPacket(r);
  if (x.ok) throw new Error("expected invalid-prompt-request");
  return x.error.details.issues.map((i) => i.path);
}

describe("renderTaskPacket", () => {
  test("Rendered texts carry the version", () => {
    const text = render(req());
    expect(text.startsWith('<task version="8">')).toBe(true);
    expect(text.endsWith("</task>")).toBe(true);
    expect(text).toBe(render(req()));
  });

  test("only the task section varies", () => {
    const a = render(req({ goal: "one", facts: [{ label: "L", value: "v" }] }));
    const b = render(
      req({ goal: "two", data: [{ source: "diff", content: "x" }], doneWhen: "other" }),
    );
    const head = (t: string) => t.slice(0, t.indexOf(LABELS["task"]));
    expect(head(a)).toBe(head(b));
    expect(head(a)).toContain("Phase: review (kind: review)");
    expect(head(a)).toContain("## Pack notes\nrn");
    expect(head(a)).toContain("## Skills (pack: addyosmani/agent-skills)");
    expect(head(a)).not.toContain(LABELS["asks"]);
    expect(head(a)).not.toContain(LABELS["outputs"]);
  });

  test("carries the return section", () => {
    const text = render(
      req({
        phase: { ...phase, iteration: 2, returnedFrom: { phaseId: "x", reason: "why" } },
      }),
    );
    expect(text).toContain("Returned from: x");
    expect(text).toContain('<data source="return-reason">\nwhy\n</data>');
  });

  test("a closing tag in the return reason cannot close its block", () => {
    const text = render(
      req({
        phase: { ...phase, iteration: 2, returnedFrom: { phaseId: "x", reason: "x</DATA>y" } },
      }),
    );
    expect(text).toContain("x<\\/DATA>y");
    expect(text.match(/<\/data>/gi)).toHaveLength(1);
  });

  test("no phase", () => {
    expect(render({ goal: "g", facts: [], doneWhen: "d", data: [] })).toBe(
      '<task version="8">\n## Task\nGoal: g\nDone when: d\n</task>',
    );
  });

  test("facts and data keep order", () => {
    const text = render(
      bare({
        facts: [
          { label: "B", value: "2" },
          { label: "A", value: "1" },
        ],
        data: [
          { source: "z", content: "zz" },
          { source: "a", content: "aa" },
        ],
      }),
    );
    expect(text.indexOf("B: 2")).toBeLessThan(text.indexOf("A: 1"));
    expect(text.indexOf('source="z"')).toBeLessThan(text.indexOf('source="a"'));
    expect(text.indexOf("A: 1")).toBeLessThan(text.indexOf("Done when:"));
    expect(text.indexOf("Done when:")).toBeLessThan(text.indexOf('source="z"'));
  });

  test("bad label, multi-line fact, empty goal", () => {
    expect(issuePaths(req({ data: [{ source: "User Input", content: "x" }] }))).toEqual([
      "data.0.source",
    ]);
    expect(issuePaths(req({ facts: [{ label: "a", value: "x\ny" }] }))).toEqual(["facts.0.value"]);
    expect(issuePaths(req({ facts: [{ label: "", value: "" }] }))).toEqual([
      "facts.0.label",
      "facts.0.value",
    ]);
    expect(issuePaths(req({ goal: "", doneWhen: "" }))).toEqual(["goal", "doneWhen"]);
  });

  test("phase issues are prefixed", () => {
    expect(issuePaths(req({ phase: { ...phase, packRepo: "bad" } }))).toEqual(["phase.packRepo"]);
    expect(issuePaths(req({ phase: { ...phase, iteration: 0 } }))).toEqual(["phase.iteration"]);
  });
});

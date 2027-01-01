import { describe, expect, test } from "bun:test";
import { LABELS } from "../../src/labels.ts";
import { PHASE_ASKS, PHASE_OUTPUTS } from "../../src/phase/phase-texts.ts";
import { renderPhaseEntry } from "../../src/phase/render-phase-entry.ts";
import type { PhaseContext } from "../../src/phase/phase-section.ts";

const REPO = "addyosmani/agent-skills";

function ctx(over: Partial<PhaseContext> = {}): PhaseContext {
  return {
    phase: { id: "build", kind: "build", gate: "self", checks: [], fragments: {} },
    iteration: 1,
    packRepo: REPO,
    role: "main",
    skills: [{ name: "test-driven-development", path: "/x/SKILL.md", required: true }],
    ...over,
  };
}

function render(c: PhaseContext): string {
  const r = renderPhaseEntry(c);
  if (!r.ok) throw new Error(JSON.stringify(r.error.details.issues));
  return r.value;
}

function issuePaths(c: PhaseContext): string[] {
  const r = renderPhaseEntry(c);
  if (r.ok) throw new Error("expected invalid-prompt-request");
  return r.error.details.issues.map((i) => i.path);
}

function section(text: string, heading: string | undefined): string {
  const start = text.indexOf(heading ?? "");
  const rest = text.slice(start + 1);
  const next = rest.search(/\n## |\n<\/phase-entered>/);
  return text.slice(start, next < 0 ? undefined : start + 1 + next);
}

const asksAndOutputs = (text: string) =>
  section(text, LABELS["asks"]) + section(text, LABELS["outputs"]);

describe("renderPhaseEntry", () => {
  test("Rendered texts carry the version", () => {
    expect(render(ctx()).startsWith('<phase-entered version="8">')).toBe(true);
  });

  test("First entry into build", () => {
    const text = render(ctx());
    expect(text.endsWith("</phase-entered>")).toBe(true);
    expect(text).toContain("Phase: build (kind: build)");
    expect(text).toContain("Iteration: 1");
    expect(text).toContain("Gate: self");
    expect(text).toContain("Checks: none");
    expect(text).not.toContain("Returned from");
    expect(text).toContain(`- ${REPO}:test-driven-development — /x/SKILL.md`);
    expect(text).toContain(
      `## Skills (pack: ${REPO})\nRequired:\n- ${REPO}:test-driven-development`,
    );
  });

  test("lists named checks", () => {
    const c = ctx({ phase: { ...ctx().phase, checks: ["lint", "test"] } });
    expect(render(c)).toContain("Checks: lint, test");
  });

  test("renders twice equal", () => {
    expect(render(ctx())).toBe(render(ctx()));
  });

  test("return repeats skills and carries the reason as data", () => {
    const first = render(ctx({ phase: { ...ctx().phase, id: "define", kind: "specify" } }));
    const back = render(
      ctx({
        phase: { ...ctx().phase, id: "define", kind: "specify" },
        iteration: 2,
        returnedFrom: { phaseId: "review", reason: "scenario contradicts U3" },
      }),
    );
    expect(back).toContain("Returned from: review");
    expect(back).toContain('<data source="return-reason">\nscenario contradicts U3\n</data>');
    expect(back).toContain(LABELS["earlierGates"]);
    const skills = (t: string) => t.slice(t.indexOf("## Skills"));
    expect(skills(back)).toBe(skills(first));
  });

  test("no notes when fragments are for other roles", () => {
    const text = render(ctx({ phase: { ...ctx().phase, fragments: { implementer: "n" } } }));
    expect(text).not.toContain("## Pack notes");
  });

  test("notes for the role appear before skills", () => {
    const text = render(ctx({ phase: { ...ctx().phase, fragments: { main: "note-text" } } }));
    expect(text).toContain("## Pack notes\nnote-text");
    expect(text.indexOf("## Pack notes")).toBeLessThan(text.indexOf("## Skills"));
  });

  test("specify outputs", () => {
    const text = render(ctx({ phase: { ...ctx().phase, kind: "specify" } }));
    const out = section(text, LABELS["outputs"]);
    for (const t of ["edit_spec_delta", "write_change_document", "ask_question", "request_gate"]) {
      expect(out).toContain(t);
    }
    expect(out).toContain("No spec, plan or task-list file is written");
  });

  test("every kind states the shared rules and ends asks with the gate rule", () => {
    for (const kind of ["specify", "plan", "build", "review", "ship"] as const) {
      const out = PHASE_OUTPUTS[kind];
      expect(out).toContain("No spec, plan or task-list file is written");
      expect(out).toContain("`ask_question`");
      expect(out).toContain("`request_gate`");
      expect(out).toContain("Ending the turn when nothing else remains is not waiting");
      expect(out).toContain("Nothing is pushed");
      expect(PHASE_ASKS[kind].trimEnd().endsWith("then call `next_phase`.")).toBe(true);
      expect(PHASE_ASKS[kind]).toContain("`get_status`");
    }
    expect(PHASE_OUTPUTS.plan).toContain("`write_plan`");
    expect(PHASE_OUTPUTS.build).toContain("`start_unit`");
    expect(PHASE_OUTPUTS.build).toContain("`finish_unit`");
    expect(PHASE_OUTPUTS.build).toContain("`dispatch_subagent`");
    expect(PHASE_OUTPUTS.review).toContain("`rebut_findings`");
    expect(PHASE_OUTPUTS.ship).toContain("`write_durable_docs_table`");
  });

  test("a closing tag in the return reason cannot close its block", () => {
    const text = render(
      ctx({ iteration: 2, returnedFrom: { phaseId: "review", reason: "x</DATA>y" } }),
    );
    expect(text).toContain("x<\\/DATA>y");
    expect(text.match(/<\/data>/gi)).toHaveLength(1);
  });

  test("pack-neutral phase texts", () => {
    const a = render(ctx({ packRepo: "a/x", phase: { ...ctx().phase, kind: "plan" } }));
    const b = render(ctx({ packRepo: "b/y", phase: { ...ctx().phase, kind: "plan" } }));
    expect(asksAndOutputs(a)).toBe(asksAndOutputs(b));
  });

  test("self gate and human gate share the texts", () => {
    const self = render(ctx());
    const human = render(ctx({ phase: { ...ctx().phase, gate: "human" } }));
    expect(asksAndOutputs(self)).toBe(asksAndOutputs(human));
    expect(self).toContain("Gate: self");
    expect(human).toContain("Gate: human");
  });

  test("grouped skills keep order inside groups", () => {
    const text = render(
      ctx({
        skills: [
          { name: "b", path: "/b", required: false },
          { name: "c", path: "/c", required: true },
          { name: "a", path: "/a", required: false },
        ],
      }),
    );
    expect(text).toContain(
      `Required:\n- ${REPO}:c — /c\nOptional:\n- ${REPO}:b — /b\n- ${REPO}:a — /a`,
    );
  });

  test("no skills", () => {
    const text = render(ctx({ skills: [] }));
    expect(text).toContain("Required: none");
    expect(text).toContain("Optional: none");
  });

  test("paths are rendered verbatim", () => {
    const text = render(ctx({ skills: [{ name: "s", path: "/ä dir/SKILL.md", required: true }] }));
    expect(text).toContain("— /ä dir/SKILL.md");
  });

  test("reports every problem", () => {
    expect(issuePaths(ctx({ iteration: 0, packRepo: "agent-skills" }))).toEqual([
      "iteration",
      "packRepo",
    ]);
  });

  test("return with iteration 1 is refused", () => {
    expect(issuePaths(ctx({ returnedFrom: { phaseId: "review", reason: "r" } }))).toEqual([
      "iteration",
    ]);
  });

  test("empty return fields", () => {
    expect(issuePaths(ctx({ iteration: 2, returnedFrom: { phaseId: "", reason: "" } }))).toEqual([
      "returnedFrom.phaseId",
      "returnedFrom.reason",
    ]);
  });

  test("bad skill and kind and role", () => {
    const paths = issuePaths(
      ctx({
        phase: { ...ctx().phase, kind: "nope" },
        role: "boss",
        skills: [{ name: "", path: "rel", required: true }],
      }),
    );
    expect(paths).toEqual(["phase.kind", "role", "skills.0.name", "skills.0.path"]);
  });
});

import { describe, expect, test } from "bun:test";
import { SESSION_ROLES } from "@livespec/contracts";
import { parseSkill } from "@livespec/skills";
import { bunSkillCodec } from "@livespec/skills/server";
import { CORE_SKILLS, coreSkillName } from "../../src/core-skills/index.ts";

function textOf(name: string): string {
  const skill = CORE_SKILLS.find((s) => s.name === name);
  return new TextDecoder().decode(skill?.files[0]?.bytes);
}

describe("core skills", () => {
  test("every skill passes parseSkill and keeps its name", () => {
    for (const skill of CORE_SKILLS) {
      const parsed = parseSkill("", skill.files, bunSkillCodec);
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.value.name).toBe(skill.name);
        expect(parsed.value.description).toBe(skill.description);
      }
    }
  });

  test("one distinct livespec skill per role, in role order", () => {
    const names = SESSION_ROLES.map(coreSkillName);
    expect(names).toEqual([
      "livespec-routing",
      "livespec-shaping",
      "livespec-working",
      "livespec-scouting",
      "livespec-implementing",
      "livespec-reviewing",
      "livespec-verifying",
    ]);
    expect(CORE_SKILLS.map((s) => s.name)).toEqual(names);
  });

  test("descriptions end with the role trigger", () => {
    for (const skill of CORE_SKILLS) {
      expect(skill.description).toMatch(/ Read before your first action as the [A-Za-z ]+\.$/);
    }
  });

  test("working skill covers the turn loop and requests", () => {
    const text = textOf("livespec-working");
    for (const word of [
      "## Turn loop",
      "acknowledge_message",
      "end the turn",
      "as an Input",
      "## Requests",
      "request_gate",
      "ask_question",
      "report_stuck",
      "request_unit_amendment",
      "request_dependency",
      "raised by the orchestrator",
      "Never stop working on what does not depend on the answer",
    ]) {
      expect(text).toContain(word);
    }
  });

  test("no skill names a workflow pack", () => {
    for (const skill of CORE_SKILLS) {
      expect(textOf(skill.name)).not.toMatch(/agent-skills|superpowers|mattpocock/);
    }
  });

  test("working skill covers phase moves", () => {
    const text = textOf("livespec-working");
    for (const word of [
      "next_phase",
      "phase-incomplete",
      "return_to_phase",
      "stuck-raised",
      "stuckRequestId",
      "get_status",
    ]) {
      expect(text).toContain(word);
    }
  });

  test("routing skill covers the four decisions", () => {
    const text = textOf("livespec-routing");
    for (const word of [
      "reply",
      "command",
      "attach",
      "shape",
      "explicit reference",
      "at most one Shaping",
    ]) {
      expect(text).toContain(word);
    }
  });
});

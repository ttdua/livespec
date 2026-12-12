import { describe, expect, test } from "bun:test";
import { SESSION_ROLES } from "@livespec/contracts";
import { coreSkillName } from "../core-skills/index.ts";
import { PROMPT_SET_VERSION } from "../version.ts";
import { renderRolePrompt } from "./render-role-prompt.ts";
import { COMMIT_RULE, PACK_RULE, PROTOCOL } from "./protocol.ts";
import { PERSONA_SECTIONS, REVIEWER_PERSONAS, ROLE_SECTIONS } from "./roles.ts";

const PATH = "/skills/livespec/SKILL.md";

function render(role: string, persona?: string, path = PATH): string {
  const result = renderRolePrompt(
    persona === undefined ? { role, coreSkillPath: path } : { role, persona, coreSkillPath: path },
  );
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

function issuesOf(role: string, persona?: string, path = PATH) {
  const result = renderRolePrompt(
    persona === undefined ? { role, coreSkillPath: path } : { role, persona, coreSkillPath: path },
  );
  if (result.ok) throw new Error("expected invalid-prompt-request");
  return result.error.details.issues;
}

describe("renderRolePrompt", () => {
  test("every role renders with the marker, its role section, the protocol and its core skill", () => {
    for (const role of SESSION_ROLES) {
      const persona = role === "reviewer" ? "whole-change" : undefined;
      const text = render(role, persona);
      const marker =
        role === "reviewer"
          ? `<!-- livespec prompts v${PROMPT_SET_VERSION} · role: reviewer · persona: whole-change -->`
          : `<!-- livespec prompts v${PROMPT_SET_VERSION} · role: ${role} -->`;
      expect(text.startsWith(marker)).toBe(true);
      expect(text).toContain(ROLE_SECTIONS[role]);
      expect(text).toContain(PROTOCOL);
      expect(text).toContain(coreSkillName(role));
      expect(text).toContain(PATH);
    }
  });

  test("main starts with the version marker", () => {
    expect(render("main").startsWith("<!-- livespec prompts v1 · role: main -->")).toBe(true);
  });

  test("two main renders with the same path are byte-identical", () => {
    expect(render("main")).toBe(render("main"));
  });

  test("the protocol text is included unchanged in every role", () => {
    for (const role of SESSION_ROLES) {
      const persona = role === "reviewer" ? "security" : undefined;
      expect(render(role, persona)).toContain(PROTOCOL);
    }
  });

  test("the protocol names the five required points", () => {
    expect(PROTOCOL).toContain("`get_status`");
    expect(PROTOCOL).toContain("data");
    expect(PROTOCOL).toContain("`ask_question`, `request_gate`, `report_stuck`");
    expect(PROTOCOL).toContain("submit tool");
    expect(PROTOCOL).toContain("Never push");
    expect(PROTOCOL).toContain("refused");
  });

  test("the commit rule is present only for main and implementer", () => {
    for (const role of SESSION_ROLES) {
      const persona = role === "reviewer" ? "ui" : undefined;
      const has = render(role, persona).includes(COMMIT_RULE);
      expect(has).toBe(role === "main" || role === "implementer");
    }
    expect(COMMIT_RULE).toContain("Livespec-Unit: <change>/<unit>");
  });

  test("the pack rule is present in every role and names no pack", () => {
    for (const role of SESSION_ROLES) {
      const persona = role === "reviewer" ? "performance" : undefined;
      expect(render(role, persona)).toContain(PACK_RULE);
    }
    expect(PACK_RULE).not.toMatch(/agent-skills|superpowers|mattpocock/);
    expect(PACK_RULE).toContain("<owner>/<repo>:<skill>");
  });

  test("the output holds no session detail", () => {
    for (const role of SESSION_ROLES) {
      const persona = role === "reviewer" ? "whole-change" : undefined;
      const text = render(role, persona);
      for (const id of ["p-test-1", "c-test-1", "s-test-1", "u-test-1"]) {
        expect(text).not.toContain(id);
      }
      expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/);
      expect(text).not.toContain("/work/");
      expect(text).not.toMatch(/claude|gpt|gemini/i);
    }
  });

  test("the implementer role section names ask_parent", () => {
    expect(ROLE_SECTIONS.implementer).toContain("ask_parent");
  });

  test("the reviewer personas are exactly the four named ones", () => {
    expect([...REVIEWER_PERSONAS]).toEqual(["whole-change", "security", "performance", "ui"]);
  });

  test("security and ui reviewer prompts differ only in the marker persona and the persona focus", () => {
    const normalise = (text: string, persona: "security" | "ui"): string =>
      text
        .replace(`· persona: ${persona} -->`, "· persona: P -->")
        .replace(PERSONA_SECTIONS[persona], "FOCUS");
    expect(normalise(render("reviewer", "security"), "security")).toBe(
      normalise(render("reviewer", "ui"), "ui"),
    );
  });

  test("an unknown persona is refused at persona", () => {
    expect(issuesOf("reviewer", "style").map((i) => i.path)).toEqual(["persona"]);
  });

  test("a reviewer without a persona is refused at persona", () => {
    expect(issuesOf("reviewer").map((i) => i.path)).toEqual(["persona"]);
  });

  test("a persona on main is refused at persona", () => {
    expect(issuesOf("main", "security").map((i) => i.path)).toEqual(["persona"]);
  });

  test("an unknown role is refused at role", () => {
    expect(issuesOf("pack").map((i) => i.path)).toEqual(["role"]);
  });

  test("a relative core skill path is refused at coreSkillPath", () => {
    expect(issuesOf("main", undefined, "skills/livespec/SKILL.md").map((i) => i.path)).toEqual([
      "coreSkillPath",
    ]);
  });

  test("paths with spaces and non-ASCII are rendered verbatim", () => {
    expect(render("main", undefined, "/a b/ü/SKILL.md")).toContain("/a b/ü/SKILL.md");
  });
});

import { describe, expect, test } from "bun:test";
import {
  CORE_SKILLS,
  coreSkillName,
  PROMPT_SET_VERSION,
  REVIEWER_PERSONAS,
  renderDataBlock,
  renderPhaseEntry,
  renderRolePrompt,
  renderTaskPacket,
} from "@livespec/prompts";

describe("@livespec/prompts entries", () => {
  test("root entry exports PROMPT_SET_VERSION as a number", () => {
    expect(typeof PROMPT_SET_VERSION).toBe("number");
  });

  test("root entry exports the core skills", () => {
    expect(CORE_SKILLS).toHaveLength(7);
    expect(coreSkillName("main")).toBe("livespec-working");
  });

  test("root entry exports renderRolePrompt and REVIEWER_PERSONAS", () => {
    expect(typeof renderRolePrompt).toBe("function");
    expect(REVIEWER_PERSONAS).toHaveLength(4);
  });

  test("root entry exports renderPhaseEntry and renderTaskPacket", () => {
    expect(typeof renderPhaseEntry).toBe("function");
    expect(typeof renderTaskPacket).toBe("function");
  });

  test("Data block renderer is exported", () => {
    expect(renderDataBlock({ source: "scout-result", content: "a </data> b" })).toBe(
      '<data source="scout-result">\na <\\/data> b\n</data>',
    );
  });
});

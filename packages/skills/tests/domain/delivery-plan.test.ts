import { describe, expect, test } from "bun:test";
import { inlineBlock, itemOutcome, planLinks } from "../../src/domain/delivery-plan.ts";

describe("planLinks", () => {
  test("two links per skill in LINK_DIRS order", () => {
    expect(planLinks("/w", [{ name: "a", target: "/r/v/h/a" }])).toEqual([
      {
        skill: "a",
        linkPath: "/w/.agents/skills/a",
        target: "/r/v/h/a",
        excludePattern: "/.agents/skills/a",
      },
      {
        skill: "a",
        linkPath: "/w/.claude/skills/a",
        target: "/r/v/h/a",
        excludePattern: "/.claude/skills/a",
      },
    ]);
  });
});

describe("inlineBlock", () => {
  test("no omitted files", () => {
    expect(inlineBlock("a", "# A", 0)).toBe('<skill name="a">\n# A\n</skill>');
  });
  test("omitted files add a note before the closing tag", () => {
    expect(inlineBlock("a", "# A", 1)).toBe(
      '<skill name="a">\n# A\n(1 supporting file(s) not included)\n</skill>',
    );
  });
});

describe("itemOutcome", () => {
  test("any created or in-place result delivers", () => {
    expect(itemOutcome(["created", "path-exists"])).toEqual({ outcome: "delivered", reason: null });
    expect(itemOutcome(["link-failed", "in-place"])).toEqual({
      outcome: "delivered",
      reason: null,
    });
  });
  test("otherwise the first failing reason is kept", () => {
    expect(itemOutcome(["path-exists", "link-failed"])).toEqual({
      outcome: "not-delivered",
      reason: "path-exists",
    });
  });
});

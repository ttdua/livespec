import { describe, expect, test } from "bun:test";
import { smokeAgent } from "./support.ts";

describe("Agent smoke tests", () => {
  test("Smoke test without the agent", () => {
    const skipped = smokeAgent({}, "CLAUDE");
    expect("skip" in skipped && skipped.skip).toContain("SMOKE_CLAUDE_COMMAND");
    const noModel = smokeAgent({ SMOKE_CLAUDE_COMMAND: "bun" }, "CLAUDE");
    expect("skip" in noModel && noModel.skip).toContain("SMOKE_CLAUDE_MODEL");
    const missing = smokeAgent(
      { SMOKE_CLAUDE_COMMAND: "no-such-agent-binary x", SMOKE_CLAUDE_MODEL: "m" },
      "CLAUDE",
    );
    expect("skip" in missing && missing.skip).toContain("no-such-agent-binary");
  });

  test("a configured agent yields its split command and model", () => {
    const env = { SMOKE_OPENCODE_COMMAND: "bun acp --x", SMOKE_OPENCODE_MODEL: "p/m" };
    expect(smokeAgent(env, "OPENCODE")).toEqual({
      command: "bun",
      args: ["acp", "--x"],
      model: "p/m",
    });
  });
});

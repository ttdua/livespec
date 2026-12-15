import { describe, expect, test } from "bun:test";
import { chmod, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathWithoutNode, smokeAgent } from "./support.ts";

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

  test("PiG smoke test without the agent", () => {
    expect(smokeAgent({}, "PIG")).toEqual({ skip: "SMOKE_PIG_COMMAND is not set" });
  });

  test("pathWithoutNode drops directories holding node and keeps the order", async () => {
    const withNode = await mkdtemp(join(tmpdir(), "smoke-node-"));
    try {
      const node = join(withNode, "node");
      await Bun.write(node, "#!/bin/sh\n");
      await chmod(node, 0o755);
      const path = ["/a/first", withNode, "/b/second"].join(":");
      expect(pathWithoutNode(path)).toBe("/a/first:/b/second");
    } finally {
      await rm(withNode, { recursive: true, force: true });
    }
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

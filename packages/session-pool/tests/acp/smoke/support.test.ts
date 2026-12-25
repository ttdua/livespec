import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { chmod, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isLockingConfinement } from "../../../src/sandbox/confinement.ts";
import { pathWithoutNode, smokeAgent, tempProject } from "./support.ts";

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

  test("the reviewer's checkout is locked and its scratch folder lies beside it", async () => {
    const project = await tempProject();
    try {
      const { root, repo, confinement } = project;
      expect(repo).toBe(join(root, "o", "r"));
      expect(existsSync(join(repo, ".git"))).toBe(true);
      expect(confinement.lockedPaths).toEqual([root]);
      expect(await Bun.file(join(repo, ".gitignore")).text()).toBe("target/\n");
      expect(confinement.writablePaths).toEqual([join(repo, "target")]);
      expect(existsSync(join(repo, "target"))).toBe(true);
      expect(Bun.spawnSync(["git", "status", "--porcelain"], { cwd: repo }).stdout.toString()).toBe(
        "",
      );
      expect(confinement.scratch).toBe(join(root, ".livespec", "i", "s"));
      expect(existsSync(confinement.tmp)).toBe(true);
      expect(isLockingConfinement(confinement)).toBe(true);
    } finally {
      await project.remove();
    }
  });
});

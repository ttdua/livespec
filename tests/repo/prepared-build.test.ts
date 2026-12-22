import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { requirePreparedWebBuild } from "../support/web-binary.ts";

const TASKFILE = `version: "3"
tasks:
  build:web:
    sources: [in.txt]
    generates: [out.txt]
    cmds: [cp in.txt out.txt]
`;

const created: string[] = [];
afterAll(() => {
  for (const dir of created) rmSync(dir, { recursive: true, force: true });
});

/** A temp project whose `build:web` task has a source and has never run. */
function project(): string {
  const dir = mkdtempSync(join(tmpdir(), "prepared-build-"));
  created.push(dir);
  writeFileSync(join(dir, "Taskfile.yml"), TASKFILE);
  writeFileSync(join(dir, "in.txt"), "in\n");
  return dir;
}

describe("requirePreparedWebBuild", () => {
  test("a stale build is refused without running the task", () => {
    const dir = project();
    expect(() => requirePreparedWebBuild(dir)).toThrow("run `task build:web` first");
    expect(existsSync(join(dir, "out.txt"))).toBe(false);
  });

  test("a current build is accepted", () => {
    const dir = project();
    const build = Bun.spawnSync(["task", "build:web"], { cwd: dir });
    expect(build.exitCode).toBe(0);
    expect(() => requirePreparedWebBuild(dir)).not.toThrow();
  });
});

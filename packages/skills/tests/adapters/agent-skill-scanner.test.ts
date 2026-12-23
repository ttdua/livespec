import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testCodec } from "../testing/test-codec.ts";
import { fsAgentSkillScanner } from "../../src/adapters/agent-skill-scanner.ts";

let dir: string;
let home: string;
let wt: string;
let skillsRoot: string;
beforeEach(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), "skills-scan-")));
  home = join(dir, "home");
  wt = join(dir, "wt");
  skillsRoot = join(dir, "root");
  await mkdir(home);
  await mkdir(wt);
  await mkdir(join(skillsRoot, "v/h/ours"), { recursive: true });
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const scanner = () => fsAgentSkillScanner({ home, skillsRoot, codec: testCodec });
const skill = async (path: string, name?: string) => {
  await mkdir(path, { recursive: true });
  if (name !== undefined)
    await writeFile(join(path, "SKILL.md"), `---\nname: ${name}\ndescription: d\n---\n`);
};

describe("fsAgentSkillScanner", () => {
  test("names come from folder names and the front-matter name", async () => {
    await skill(join(home, ".claude/skills/folder-a"), "fm-a");
    await skill(join(home, ".pi/agent/skills/b"));
    await skill(join(wt, ".pi/skills/c"), "c2");
    await skill(join(wt, ".agents/skills/d"));
    const names = await scanner().names({ worktreeDir: wt });
    expect([...names].toSorted()).toEqual(["b", "c", "c2", "d", "fm-a", "folder-a"]);
  });

  test("a symlinked skill folder is counted", async () => {
    await skill(join(dir, "elsewhere/x"), "x-fm");
    await mkdir(join(home, ".claude/skills"), { recursive: true });
    await symlink(join(dir, "elsewhere/x"), join(home, ".claude/skills/x"), "dir");
    expect([...(await scanner().names({}))].toSorted()).toEqual(["x", "x-fm"]);
  });

  test("a link into skillsRoot is ignored", async () => {
    await mkdir(join(home, ".agents/skills"), { recursive: true });
    await symlink(join(skillsRoot, "v/h/ours"), join(home, ".agents/skills/ours"), "dir");
    expect((await scanner().names({})).size).toBe(0);
  });

  test("files are not skills, missing folders are fine and the worktree is optional", async () => {
    await mkdir(join(home, ".agents/skills"), { recursive: true });
    await writeFile(join(home, ".agents/skills/file"), "");
    expect((await scanner().names({})).size).toBe(0);
    expect((await scanner().names({ worktreeDir: join(dir, "missing") })).size).toBe(0);
  });
});

describe("fsAgentSkillScanner SKILL.md limits", () => {
  test("an oversized SKILL.md counts only the folder name", async () => {
    const path = join(home, ".agents/skills/big");
    await mkdir(path, { recursive: true });
    const pad = "x".repeat(70 * 1024);
    await writeFile(join(path, "SKILL.md"), `---\nname: big-fm\ndescription: ${pad}\n---\n`);
    expect([...(await scanner().names({}))]).toEqual(["big"]);
  });
});

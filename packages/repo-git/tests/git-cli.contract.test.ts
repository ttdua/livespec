import { afterAll, describe, expect, test } from "bun:test";
import type { GitPort } from "@livespec/contracts";
import { noopLogger } from "@livespec/contracts/fakes";
import { describeGitContract } from "@livespec/contracts/testing";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { cliSubject } from "./support/subject.ts";
import { GitCli } from "../src/index.ts";
import { cleanupTemp, gitSync, isolatedGitEnv } from "./support/temp.ts";

afterAll(cleanupTemp);

describeGitContract("GitCli", () => cliSubject());

describe("GitCli changedPaths", () => {
  async function world() {
    const s = cliSubject();
    const dir = `${s.workDir}/clone`;
    const cloned = await s.git.clone(s.remoteUrl, dir);
    if (!cloned.ok) throw new Error(cloned.error.message);
    const commit = async (message: string) => {
      const made = await s.git.commitAll(dir, { message });
      if (!made.ok) throw new Error(made.error.message);
      return made.value.sha;
    };
    const paths = async (ref: string) => {
      const read = await s.git.changedPaths(dir, ref);
      if (!read.ok) throw new Error(read.error.message);
      return read.value;
    };
    return { ...s, dir, commit, paths };
  }

  test("a name with a space, quotes or non-ASCII letters comes back as it is", async () => {
    const w = await world();
    const names = [' lead and "quoted".md', "specs/a b.md", "specs/quy tắc.md"];
    for (const name of names) await w.writeFile(w.dir, name, name);
    expect(await w.paths(await w.commit("names"))).toEqual(names);
  });

  test("diff.renames of a git configuration does not hide the old path", async () => {
    const w = await world();
    await w.writeFile(w.dir, "src.md", "a line that stays the same\n");
    await w.commit("seed");
    await w.git.setConfig(w.dir, "diff.renames", "copies");
    await w.git.removeFiles(w.dir, ["src.md"]);
    await w.writeFile(w.dir, "specs/src.md", "a line that stays the same\n");
    expect(await w.paths(await w.commit("move"))).toEqual(["specs/src.md", "src.md"]);
  });

  test("a submodule that the project ignores is still listed", async () => {
    const w = await world();
    const env = isolatedGitEnv(w.workDir);
    await w.writeFile(
      w.dir,
      ".gitmodules",
      '[submodule "dep"]\n\tpath = dep\n\turl = ./dep\n\tignore = all\n',
    );
    await w.commit("modules");
    const head = gitSync(w.dir, env, "rev-parse", "HEAD").trim();
    gitSync(w.dir, env, "update-index", "--add", "--cacheinfo", `160000,${head},dep`);
    gitSync(w.dir, env, "commit", "-m", "link");
    expect(await w.paths("HEAD")).toEqual(["dep"]);
  });

  test("a replacement ref does not change the paths of a commit", async () => {
    const w = await world();
    const env = isolatedGitEnv(w.workDir);
    await w.writeFile(w.dir, "src/a.ts", "code");
    const real = await w.commit("code");
    gitSync(w.dir, env, "reset", "--hard", "HEAD^");
    await w.writeFile(w.dir, "specs/a.md", "spec");
    const fake = await w.commit("spec");
    gitSync(w.dir, env, "replace", real, fake);
    expect(await w.paths(real)).toEqual(["src/a.ts"]);
  });

  test("a leading byte order mark stays part of the name", async () => {
    const w = await world();
    await w.writeFile(w.dir, "\uFEFFspecs/a.ts", "code");
    expect(await w.paths(await w.commit("mark"))).toEqual(["\uFEFFspecs/a.ts"]);
  });

  test("a ref that looks like an option is refused", async () => {
    const w = await world();
    const read = await w.git.changedPaths(w.dir, "--output=x");
    expect(read.ok ? "ok" : read.error.code).toBe("failed");
  });
});

describe("GitCli reads the stored history", () => {
  /** base → code → top, where a local rewrite makes `top` look like a child of `base`. */
  async function world() {
    const s = cliSubject();
    const dir = `${s.workDir}/clone`;
    const cloned = await s.git.clone(s.remoteUrl, dir);
    if (!cloned.ok) throw new Error(cloned.error.message);
    const env = isolatedGitEnv(s.workDir);
    const run = (...args: string[]) => gitSync(dir, env, ...args).trim();
    const commit = (message: string) => {
      run("commit", "--allow-empty", "-m", message);
      return run("rev-parse", "HEAD");
    };
    const base = run("rev-parse", "HEAD");
    const code = commit("code");
    const top = commit("top");
    const read = async (git: GitPort) => {
      const found = await git.readCommit(dir, top);
      const ancestor = await git.isAncestor(dir, code, top);
      if (!found.ok || !ancestor.ok) throw new Error("unreadable history");
      return { parents: found.value.parents, ancestor: ancestor.value };
    };
    const graft = () => {
      const file = join(dir, ".git", "info", "grafts");
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, `${top} ${base}\n`);
      return file;
    };
    return { git: s.git, env, run, base, code, top, read, graft };
  }

  test("a replacement ref is ignored", async () => {
    const w = await world();
    const fake = w.run("commit-tree", `${w.top}^{tree}`, "-p", w.base, "-m", "top");
    w.run("replace", w.top, fake);
    expect(await w.read(w.git)).toEqual({ parents: [w.code], ancestor: true });
  });

  test("a graft is ignored", async () => {
    const w = await world();
    w.graft();
    expect(await w.read(w.git)).toEqual({ parents: [w.code], ancestor: true });
  });

  test("the caller's environment cannot switch a rewrite on", async () => {
    const w = await world();
    const env = { ...w.env, GIT_GRAFT_FILE: w.graft() };
    expect(await w.read(new GitCli({ logger: noopLogger, env }))).toEqual({
      parents: [w.code],
      ancestor: true,
    });
  });
});

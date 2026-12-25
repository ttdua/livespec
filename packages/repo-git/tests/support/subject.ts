import { mkdirSync, writeFileSync } from "node:fs";
import { readFile as readText } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { noopLogger } from "@livespec/contracts/fakes";
import type { GitSubject } from "@livespec/contracts/testing";
import { GitCli, type GitCliOptions } from "../../src/index.ts";
import { gitSync, isolatedGitEnv, makeTemp, seedBareRemote } from "./temp.ts";

export function nonCommentLines(text: string): string[] {
  return text.split("\n").filter((line) => line !== "" && !line.startsWith("#"));
}

/** Contract subject on a fresh temporary `file://` remote. */
export function cliSubject(opts: Partial<Omit<GitCliOptions, "env">> = {}): GitSubject {
  const root = makeTemp();
  const home = join(root, "home");
  mkdirSync(home);
  const env = isolatedGitEnv(home);
  const remote = seedBareRemote(root, env);
  const workDir = join(root, "work");
  mkdirSync(workDir);
  return {
    git: new GitCli({ logger: noopLogger, ...opts, env }),
    remoteUrl: `file://${remote}`,
    workDir,
    async writeFile(dir, path, content) {
      await Bun.write(join(dir, path), content);
    },
    async readFile(dir, path) {
      const file = Bun.file(join(dir, path));
      return (await file.exists()) ? file.text() : null;
    },
    async readExcludes(repoDir) {
      const common = gitSync(repoDir, env, "rev-parse", "--git-common-dir").trim();
      const dir = isAbsolute(common) ? common : resolve(repoDir, common);
      try {
        return nonCommentLines(await readText(join(dir, "info", "exclude"), "utf8"));
      } catch {
        return [];
      }
    },
    async addUnrelatedBranch(repoDir, branch) {
      const blob = join(root, "unrelated.txt");
      writeFileSync(blob, "a");
      const id = gitSync(repoDir, env, "hash-object", "-w", blob).trim();
      const index = { ...env, GIT_INDEX_FILE: join(root, "unrelated.index") };
      gitSync(repoDir, index, "update-index", "--add", "--cacheinfo", `100644,${id},a.txt`);
      const tree = gitSync(repoDir, index, "write-tree").trim();
      const sha = gitSync(repoDir, env, "commit-tree", tree, "-m", "unrelated").trim();
      gitSync(repoDir, env, "update-ref", `refs/heads/${branch}`, sha);
    },
    async addSubmodule(dir, path) {
      const head = gitSync(remote, env, "rev-parse", "main").trim();
      const entry = `[submodule "${path}"]\n\tpath = ${path}\n\turl = file://${remote}\n`;
      writeFileSync(join(dir, ".gitmodules"), entry);
      mkdirSync(join(dir, path));
      gitSync(dir, env, "add", ".gitmodules");
      gitSync(dir, env, "update-index", "--add", "--cacheinfo", `160000,${head},${path}`);
      gitSync(dir, env, "commit", "-m", `add ${path}`);
    },
    async initSubmodule(dir, path) {
      const local = ["-c", "protocol.file.allow=always"];
      gitSync(dir, env, ...local, "submodule", "update", "--init", "--", path);
    },
  };
}

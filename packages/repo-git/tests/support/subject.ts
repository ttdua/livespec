import { mkdirSync } from "node:fs";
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
  };
}

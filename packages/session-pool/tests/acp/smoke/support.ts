import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { delimiter, join } from "node:path";
import type { SessionConfinement, SessionUpdate } from "@livespec/contracts";

export type SmokeName = "PI" | "PIG" | "OPENCODE" | "CLAUDE";
export type SmokeAgent = { command: string; args: string[]; model: string } | { skip: string };

/** The agent to smoke-test from `SMOKE_<NAME>_COMMAND` and `SMOKE_<NAME>_MODEL`, or why to skip. */
export function smokeAgent(
  env: Readonly<Record<string, string | undefined>>,
  name: SmokeName,
): SmokeAgent {
  const commandVar = `SMOKE_${name}_COMMAND`;
  const modelVar = `SMOKE_${name}_MODEL`;
  const line = env[commandVar]?.trim() ?? "";
  const model = env[modelVar]?.trim() ?? "";
  if (line === "") return { skip: `${commandVar} is not set` };
  if (model === "") return { skip: `${modelVar} is not set` };
  const [command, ...args] = line.split(/\s+/);
  if (command === undefined || Bun.which(command) === null) {
    return { skip: `${commandVar}: ${command ?? line} is not on PATH` };
  }
  return { command, args, model };
}

/** `path` without the directories that hold a `node` executable (proves a runtime needs no Node). */
export function pathWithoutNode(path: string): string {
  return path
    .split(delimiter)
    .filter((dir) => Bun.which("node", { PATH: dir }) === null)
    .join(delimiter);
}

async function git(cwd: string, args: string[]): Promise<void> {
  const proc = Bun.spawn(
    ["git", "-c", "user.name=smoke", "-c", "user.email=smoke@example.test", ...args],
    {
      cwd,
      stdout: "ignore",
      stderr: "pipe",
    },
  );
  if ((await proc.exited) !== 0) throw new Error(await new Response(proc.stderr).text());
}

/** A git repository under a projects root, with a reviewer's scratch and build folders. */
export type TempProject = {
  readonly root: string;
  readonly repo: string;
  readonly confinement: SessionConfinement;
  remove(): Promise<void>;
};

/** Ignored by git and outside the temporary folders, which the sandbox leaves writable. */
const SMOKE_BASE = join(import.meta.dir, "../../../../../.task/smoke");

/**
 * A fresh `<repository>/.task/smoke/<name>/projects/o/r` with one commit that ignores `target/`, an
 * opened `target` and `…/projects/.livespec/i/s`, all real paths.
 */
export async function tempProject(): Promise<TempProject> {
  await mkdir(SMOKE_BASE, { recursive: true });
  const temp = await realpath(await mkdtemp(join(SMOKE_BASE, "p-")));
  const root = join(temp, "projects");
  const repo = join(root, "o", "r");
  const scratch = join(root, ".livespec", "i", "s");
  const tmp = join(scratch, "tmp");
  await mkdir(repo, { recursive: true });
  await mkdir(tmp, { recursive: true });
  await git(repo, ["init", "-q"]);
  await Bun.write(join(repo, "README.md"), "smoke\n");
  await Bun.write(join(repo, ".gitignore"), "target/\n");
  const target = join(repo, "target");
  await mkdir(target);
  await git(repo, ["add", "."]);
  await git(repo, ["commit", "-q", "-m", "init"]);
  return {
    root,
    repo,
    confinement: { lockedPaths: [root], scratch, tmp, writablePaths: [target], writableFiles: [] },
    remove: () => rm(temp, { recursive: true, force: true }),
  };
}

/** Polls until a `turn-ended` update is collected or `ms` pass; resolves the update or undefined. */
export async function waitForTurnEnd(
  updates: readonly SessionUpdate[],
  ms: number,
): Promise<Extract<SessionUpdate, { kind: "turn-ended" }> | undefined> {
  const find = () => updates.find((u) => u.kind === "turn-ended");
  for (let waited = 0; find() === undefined && waited < ms; waited += 50) await Bun.sleep(50);
  return find();
}

import { mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import type { SessionUpdate } from "@livespec/contracts";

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

/** A fresh git repository with one commit. */
export async function tempWorktree(): Promise<string> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "livespec-smoke-")));
  await git(dir, ["init", "-q"]);
  await Bun.write(join(dir, "README.md"), "smoke\n");
  await git(dir, ["add", "."]);
  await git(dir, ["commit", "-q", "-m", "init"]);
  return dir;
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

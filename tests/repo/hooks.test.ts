import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { isRecord } from "@livespec/contracts";
import { ROOT } from "./helpers";

type Command = { run?: string; priority?: number; stage_fixed?: boolean };
type Hook = {
  piped?: boolean;
  parallel?: boolean;
  skip?: string[];
  commands?: Record<string, Command>;
};
type Lefthook = Record<string, unknown>;
type Taskfile = { tasks: Record<string, { cmds?: unknown[] }> };

const isTaskfile = (value: unknown): value is Taskfile => isRecord(value) && isRecord(value.tasks);

const readYaml = async (file: string): Promise<unknown> =>
  Bun.YAML.parse(await Bun.file(resolve(ROOT, file)).text());

const lefthook = (await readYaml("lefthook.yml")) as Lefthook;
const preCommit = lefthook["pre-commit"] as Hook;
const prePush = lefthook["pre-push"] as Hook;
const taskfile = await readYaml("Taskfile.yml");
if (!isTaskfile(taskfile)) {
  throw new Error("Taskfile.yml: expected `tasks`");
}

test("hooks run the local gate", () => {
  expect(preCommit.piped).toBe(true);
  expect(preCommit.parallel).not.toBe(true);
  expect(preCommit.skip).toEqual(["merge", "rebase"]);
  expect(preCommit.commands?.fmt?.run).toBe("task fmt");
  expect(preCommit.commands?.fmt?.priority).toBe(1);
  expect(preCommit.commands?.fmt?.stage_fixed).toBe(true);
  expect(preCommit.commands?.lint?.run).toBe("task lint");
  expect(preCommit.commands?.lint?.priority).toBe(2);
  expect(prePush.commands?.test?.run).toBe("task test");
  expect(prePush.commands?.["test-os"]?.run).toBe("task test:os");
  expect(taskfile.tasks.setup?.cmds).toContain("lefthook install");
});

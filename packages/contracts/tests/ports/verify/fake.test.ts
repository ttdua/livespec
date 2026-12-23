import { describe, expect, test } from "bun:test";
import { describeVerifyContract, type VerifySubject } from "../../testing/verify.ts";
import { ScriptedVerify } from "./fake.ts";

const CWD = "/work";

function scriptedSubject(): VerifySubject & { verify: ScriptedVerify } {
  const verify = new ScriptedVerify();
  verify.addDirectory(CWD);
  verify.define("pass", { exitCode: 0, durationMs: 5 });
  verify.define("exit3", { exitCode: 3, durationMs: 5 });
  verify.define("slow", { exitCode: 0, durationMs: 1000 });
  return {
    verify,
    cwd: CWD,
    commands: {
      pass: "pass",
      exit3: "exit3",
      slow: "slow",
      slowMs: 1000,
      print(text) {
        const command = `print ${text}`;
        verify.define(command, { exitCode: 0, output: text, durationMs: 1 });
        return command;
      },
      printLong(bytes, lastLine) {
        const command = `printLong ${bytes} ${lastLine}`;
        const output = `${"x".repeat(bytes - lastLine.length - 1)}\n${lastLine}`;
        verify.define(command, { exitCode: 0, output, durationMs: 1 });
        return command;
      },
    },
  };
}

describeVerifyContract("ScriptedVerify", scriptedSubject);

describe("ScriptedVerify", () => {
  test("signal termination is red with a null exit code", async () => {
    const verify = new ScriptedVerify();
    verify.addDirectory(CWD);
    verify.define("killed", { signal: "SIGKILL", durationMs: 1 });
    const outcome = await verify.run({ command: "killed", cwd: CWD, timeoutMs: 100, secrets: [] });
    expect(outcome).toMatchObject({ kind: "red", exitCode: null, signal: "SIGKILL" });
  });

  test("an already aborted signal cancels", async () => {
    const { verify, commands } = scriptedSubject();
    const controller = new AbortController();
    controller.abort();
    const outcome = await verify.run({
      command: commands.pass,
      cwd: CWD,
      timeoutMs: 100,
      secrets: [],
      signal: controller.signal,
    });
    expect(outcome).toMatchObject({ kind: "cannot-run", reason: "cancelled" });
  });

  test("same calls give same results", async () => {
    const run = async () => {
      const s = scriptedSubject();
      const request = { cwd: CWD, timeoutMs: 100, secrets: [] };
      return [
        await s.verify.run({ ...request, command: s.commands.pass }),
        await s.verify.run({ ...request, command: s.commands.exit3 }),
        await s.verify.run({ ...request, command: s.commands.slow }),
      ];
    };
    expect(await run()).toEqual(await run());
  });
});

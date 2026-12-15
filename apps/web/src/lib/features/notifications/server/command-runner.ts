import { spawn } from "node:child_process";

export type CommandRunner = (
  cmd: string,
  args: readonly string[],
) => Promise<{ code: number | null; stdout: string }>;

/** Runs `cmd` with `args` (no shell); rejects when the command cannot be spawned. */
export const runCommand: CommandRunner = (cmd, args) =>
  new Promise((resolve, reject) => {
    const child = spawn(cmd, [...args], { stdio: ["ignore", "pipe", "ignore"] });
    let stdout = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.once("error", reject);
    child.once("close", (code) => {
      resolve({ code, stdout });
    });
  });

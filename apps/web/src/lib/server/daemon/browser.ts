import { spawn } from "node:child_process";

export interface BrowserChild {
  on(event: "error", cb: (error: Error) => void): void;
  on(event: "exit", cb: (code: number | null) => void): void;
  unref(): void;
}

export type Spawner = (cmd: string, args: string[]) => BrowserChild;

export interface OpenBrowserDeps {
  command: string;
  spawn: Spawner;
  log: (message: string) => void;
}

export function openBrowser(url: string, deps: OpenBrowserDeps): void {
  let logged = false;
  const fail = (reason: string) => {
    if (logged) return;
    logged = true;
    deps.log(`Could not open the browser: ${reason}. Open ${url}`);
  };

  try {
    const child = deps.spawn(deps.command, [url]);
    child.on("error", (error) => fail(error.message));
    child.on("exit", (code) => {
      if (code !== 0) fail(`exited with code ${code ?? "null"}`);
    });
    child.unref();
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
}

export const spawnDetached: Spawner = (cmd, args) =>
  spawn(cmd, args, { detached: true, stdio: "ignore" });

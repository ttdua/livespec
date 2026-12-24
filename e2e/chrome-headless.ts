/**
 * Chrome headless shell (Chrome for Testing) as a `BrowserProvider` for
 * `@e2e-dev/web`: one `chrome-headless-shell` per worker slot on a free
 * loopback port with a throwaway profile, stopped and cleaned on release.
 * Binary: `CHROME_HEADLESS_SHELL_PATH`, else `chrome-headless-shell` on `PATH`.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { accessSync, constants, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import type { BrowserProvider } from "@e2e-dev/web";
import { isRecord } from "@livespec/contracts";

const HOST = "127.0.0.1";
// CI runners (Ubuntu 24.04) restrict the user namespaces the Chrome sandbox needs; e2e.config.ts
// passes --no-sandbox there only.
const STARTUP_TIMEOUT_MS = 15_000;
const STOP_GRACE_MS = 5_000;
/**
 * Reports a mouse that hovers (hover type 2) and points precisely (pointer type 4). Chrome otherwise
 * derives `@media (hover: hover)` from the input devices of the machine, and a CI runner has none,
 * so every `hover:` style would stay off there. `@e2e-dev/web` passes the same flag to the browsers
 * it launches itself. It goes after the caller's arguments, because Chrome takes the last value of a
 * repeated switch.
 */
const MOUSE_FLAG =
  "--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4";

type Running = { child: ChildProcess; profile: string };

export function chromeHeadless(
  options: { binary?: string; args?: readonly string[] } = {},
): BrowserProvider {
  const running = new Map<string, Running>();
  return {
    name: "chrome-headless",
    async acquire(request) {
      const binary = options.binary ?? findBinary(request.env);
      const port = await freePort();
      const profile = mkdtempSync(path.join(tmpdir(), "e2e-chrome-"));
      const args = [
        `--remote-debugging-address=${HOST}`,
        `--remote-debugging-port=${port}`,
        `--user-data-dir=${profile}`,
        "--no-first-run",
        "--no-default-browser-check",
        ...(options.args ?? []),
        MOUSE_FLAG,
        "about:blank",
      ];
      const child = spawn(binary, args, {
        env: request.env,
        detached: process.platform !== "win32",
        stdio: "ignore",
      });
      try {
        const cdpEndpoint = await waitForEndpoint(port, child, request.signal);
        request.log(`chrome-headless at ${cdpEndpoint}`);
        running.set(cdpEndpoint, { child, profile });
        return { id: cdpEndpoint, cdpEndpoint };
      } catch (cause) {
        await stop({ child, profile });
        throw cause;
      }
    },
    async release(lease) {
      const entry = running.get(lease.id);
      running.delete(lease.id);
      if (entry) await stop(entry);
    },
  };
}

function findBinary(env: Readonly<Record<string, string | undefined>>): string {
  const named = env["CHROME_HEADLESS_SHELL_PATH"]?.trim();
  if (named !== undefined && named !== "") return named;
  for (const dir of (env["PATH"] ?? "").split(path.delimiter).filter(Boolean)) {
    const file = path.join(dir, "chrome-headless-shell");
    try {
      accessSync(file, constants.X_OK);
      return file;
    } catch {
      // not here
    }
  }
  throw new Error(
    "chrome-headless-shell is not on PATH; install it from Chrome for Testing (https://googlechromelabs.github.io/chrome-for-testing/) or set CHROME_HEADLESS_SHELL_PATH",
  );
}

async function waitForEndpoint(
  port: number,
  child: ChildProcess,
  signal: AbortSignal,
): Promise<string> {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (signal.aborted) throw new Error("cancelled before chrome-headless-shell answered");
    if (child.exitCode !== null)
      throw new Error(
        `chrome-headless-shell exited with code ${child.exitCode} before its CDP server answered`,
      );
    try {
      const res = await fetch(`http://${HOST}:${port}/json/version`, {
        signal: AbortSignal.timeout(500),
      });
      if (res.ok) {
        const version: unknown = await res.json();
        if (isRecord(version) && typeof version.webSocketDebuggerUrl === "string")
          return version.webSocketDebuggerUrl;
      }
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(
    `chrome-headless-shell did not answer on port ${port} within ${STARTUP_TIMEOUT_MS}ms`,
  );
}

function stop({ child, profile }: Running): Promise<void> {
  const cleanup = () => rmSync(profile, { recursive: true, force: true });
  const pid = child.pid;
  if (child.exitCode !== null || child.signalCode !== null || pid === undefined) {
    cleanup();
    return Promise.resolve();
  }
  const signalGroup = (sig: NodeJS.Signals) => {
    try {
      if (process.platform === "win32") child.kill(sig);
      else process.kill(-pid, sig);
    } catch {
      // already gone
    }
  };
  return new Promise((resolve) => {
    const timer = setTimeout(() => signalGroup("SIGKILL"), STOP_GRACE_MS);
    child.once("exit", () => {
      clearTimeout(timer);
      cleanup();
      resolve();
    });
    signalGroup("SIGTERM");
  });
}

/** A loopback port that was free when asked. */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, HOST, () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : undefined;
      probe.close(() => (port === undefined ? reject(new Error("no free port")) : resolve(port)));
    });
  });
}

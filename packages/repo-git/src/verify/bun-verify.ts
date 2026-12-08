import { stat } from "node:fs/promises";
import type { VerifyOutcome, VerifyPort, VerifyRequest } from "@livespec/contracts";
import { inheritedEnv } from "../git-cli/runner.ts";
import { OutputBuffer } from "./output-buffer.ts";

type Stopper = "timeout" | "cancelled";
type Child = ReturnType<typeof spawnShell>;

export type BunVerifyOptions = {
  /** Wait between SIGTERM and SIGKILL, and again before abandoning pipes. Default 500. */
  readonly killGraceMs?: number;
};

function spawnShell(command: string, cwd: string) {
  return Bun.spawn(["/bin/sh", "-c", `exec 2>&1\n${command}`], {
    cwd,
    env: inheritedEnv(),
    stdin: "ignore",
    stdout: "pipe",
    stderr: "ignore",
    detached: true,
  });
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

/** Signals the whole process group; the group may already be gone. */
function signalGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
}

async function readOutput(child: Child, buffer: OutputBuffer, req: VerifyRequest): Promise<void> {
  for await (const chunk of child.stdout) {
    buffer.append(chunk);
    try {
      req.onOutput?.(buffer.tail());
    } catch {
      // A failing progress listener must not affect the run.
    }
  }
}

/** SIGTERM, then SIGKILL, to the group; `abandon` fires if a descendant still holds the pipe. */
function terminate(pid: number, graceMs: number, abandon: () => void): () => void {
  signalGroup(pid, "SIGTERM");
  let timer = setTimeout(() => {
    signalGroup(pid, "SIGKILL");
    timer = setTimeout(abandon, graceMs);
  }, graceMs);
  return () => clearTimeout(timer);
}

function mapOutcome(exitCode: number | null, signal: string | null, stopper: Stopper | null) {
  if (stopper) return { kind: "cannot-run", reason: stopper } as const;
  if (exitCode === 0) return { kind: "green", exitCode: 0 } as const;
  if (exitCode === 127) return { kind: "cannot-run", reason: "not-found" } as const;
  return { kind: "red", exitCode, signal } as const;
}

/** Real `VerifyPort`: runs the command line with `/bin/sh -c` in its own process group. */
export class BunVerify implements VerifyPort {
  readonly #graceMs: number;

  constructor(options: BunVerifyOptions = {}) {
    this.#graceMs = options.killGraceMs ?? 500;
  }

  async run(req: VerifyRequest): Promise<VerifyOutcome> {
    const started = performance.now();
    const finish = (
      outcome:
        | ReturnType<typeof mapOutcome>
        | { kind: "cannot-run"; reason: "no-directory" | "spawn-error" },
      outputTail = "",
    ): VerifyOutcome => ({ ...outcome, durationMs: performance.now() - started, outputTail });

    if (req.signal?.aborted) return finish({ kind: "cannot-run", reason: "cancelled" });
    if (!(await isDirectory(req.cwd)))
      return finish({ kind: "cannot-run", reason: "no-directory" });
    let child: Child;
    try {
      child = spawnShell(req.command, req.cwd);
    } catch {
      return finish({ kind: "cannot-run", reason: "spawn-error" });
    }
    const buffer = new OutputBuffer(req.secrets);
    const { stopper, outcome } = await this.#supervise(child, buffer, req);
    return finish(mapOutcome(outcome.exitCode, outcome.signal, stopper), buffer.tail());
  }

  async #supervise(child: Child, buffer: OutputBuffer, req: VerifyRequest) {
    let stopper: Stopper | null = null;
    let cancelKill: () => void = () => {};
    let abandon: () => void = () => {};
    const abandoned = new Promise<void>((resolve) => (abandon = resolve));
    const stop = (reason: Stopper) => {
      if (stopper) return;
      stopper = reason;
      cancelKill = terminate(child.pid, this.#graceMs, abandon);
    };
    const timer = setTimeout(() => stop("timeout"), req.timeoutMs);
    const onAbort = () => stop("cancelled");
    req.signal?.addEventListener("abort", onAbort, { once: true });
    // The signal may have fired while the directory check and spawn were pending.
    if (req.signal?.aborted) onAbort();
    try {
      const finished = Promise.all([readOutput(child, buffer, req), child.exited]);
      await Promise.race([finished, abandoned]);
      return {
        stopper: stopper as Stopper | null,
        outcome: {
          exitCode: child.exitCode,
          signal: typeof child.signalCode === "string" ? child.signalCode : null,
        },
      };
    } finally {
      clearTimeout(timer);
      cancelKill();
      req.signal?.removeEventListener("abort", onAbort);
      signalGroup(child.pid, "SIGKILL");
    }
  }
}

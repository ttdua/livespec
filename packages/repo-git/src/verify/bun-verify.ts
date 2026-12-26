import { stat } from "node:fs/promises";
import type { Logger, Timers, VerifyOutcome, VerifyPort, VerifyRequest } from "@livespec/contracts";
import { systemTimers } from "@livespec/contracts/system";
import { inheritedEnv } from "../git-cli/runner.ts";
import { OutputBuffer } from "./output-buffer.ts";
import { OutputPump } from "./output-pump.ts";

type Stopper = "timeout" | "cancelled";
type Child = ReturnType<typeof spawnShell>;
type ExitStatus = { readonly exitCode: number | null; readonly signal: string | null };
type Outcome = VerifyOutcome extends infer O
  ? O extends unknown
    ? Omit<O, "durationMs" | "outputTail">
    : never
  : never;
type EarlyFailure = "cancelled" | "no-directory" | "spawn-error";

export type BunVerifyOptions = {
  /** Receives the output failures that do not change the outcome. */
  readonly logger: Logger;
  /** Wait between SIGTERM and SIGKILL, and again before abandoning pipes. Default 500. */
  readonly killGraceMs?: number;
  /** Arms the command's timeout deadline. Default: the runtime's timers. */
  readonly timers?: Timers;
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

/** Best effort: the group may be gone or unsignalable, which is never a reason to fail the run. */
function signalGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch {
    // ESRCH, EPERM and friends: nothing more we can do.
  }
}

function hasExited(child: Child): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

function exitStatus(child: Child): ExitStatus {
  return {
    exitCode: child.exitCode,
    signal: typeof child.signalCode === "string" ? child.signalCode : null,
  };
}

function mapOutcome(status: ExitStatus, stopper: Stopper | null): Outcome {
  if (stopper) return { kind: "cannot-run", reason: stopper };
  if (status.exitCode === 0) return { kind: "green", exitCode: 0 };
  if (status.exitCode === 127) return { kind: "cannot-run", reason: "not-found" };
  return { kind: "red", exitCode: status.exitCode, signal: status.signal };
}

/** Stops a running child (SIGTERM, then SIGKILL) and decides when to stop waiting for its pipes. */
class Supervision {
  #stopper: Stopper | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;
  readonly #abandoned = Promise.withResolvers<void>();
  /** Resolves when waiting for the output pipes should stop. */
  readonly abandoned = this.#abandoned.promise;

  constructor(
    private readonly child: Child,
    private readonly graceMs: number,
  ) {}

  /** Set only when we stopped a leader that was still running. */
  get stopper(): Stopper | null {
    return this.#stopper;
  }

  stop(reason: Stopper): void {
    if (this.#stopper || hasExited(this.child)) return;
    this.#stopper = reason;
    signalGroup(this.child.pid, "SIGTERM");
    this.#timer = setTimeout(() => {
      signalGroup(this.child.pid, "SIGKILL");
      this.#timer = setTimeout(this.#abandoned.resolve, this.graceMs);
    }, this.graceMs);
  }

  /** The leader is gone; a descendant holding the pipe gets a short grace to finish writing. */
  leaderExited(): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(this.#abandoned.resolve, this.graceMs);
  }

  dispose(): void {
    clearTimeout(this.#timer);
    signalGroup(this.child.pid, "SIGKILL");
  }
}

/** Real `VerifyPort`: runs the command line with `/bin/sh -c` in its own process group. */
export class BunVerify implements VerifyPort {
  readonly #graceMs: number;
  readonly #timers: Timers;

  readonly #logger: Logger;

  constructor(options: BunVerifyOptions) {
    this.#logger = options.logger;
    this.#graceMs = options.killGraceMs ?? 500;
    this.#timers = options.timers ?? systemTimers;
  }

  async run(req: VerifyRequest): Promise<VerifyOutcome> {
    const started = performance.now();
    const done = (outcome: Outcome, outputTail = ""): VerifyOutcome => ({
      ...outcome,
      durationMs: performance.now() - started,
      outputTail,
    });
    const failure = await this.#precheck(req);
    if (failure.kind === "failed") return done({ kind: "cannot-run", reason: failure.reason });
    const buffer = new OutputBuffer(req.secrets);
    const { outcome } = await this.#supervise(failure.child, buffer, req);
    return done(outcome, buffer.tail());
  }

  async #precheck(
    req: VerifyRequest,
  ): Promise<{ kind: "failed"; reason: EarlyFailure } | { kind: "ready"; child: Child }> {
    if (req.signal?.aborted === true) return { kind: "failed", reason: "cancelled" };
    if (!(await isDirectory(req.cwd))) return { kind: "failed", reason: "no-directory" };
    try {
      return { kind: "ready", child: spawnShell(req.command, req.cwd) };
    } catch {
      return { kind: "failed", reason: "spawn-error" };
    }
  }

  async #supervise(child: Child, buffer: OutputBuffer, req: VerifyRequest) {
    const supervision = new Supervision(child, this.#graceMs);
    const pump = new OutputPump(child.stdout, buffer, req.onOutput, this.#logger);
    const timer = this.#timers.setTimeout(() => supervision.stop("timeout"), req.timeoutMs);
    const onAbort = () => supervision.stop("cancelled");
    req.signal?.addEventListener("abort", onAbort, { once: true });
    if (req.signal?.aborted === true) onAbort();
    void child.exited.then(() => supervision.leaderExited());
    try {
      await Promise.race([Promise.all([pump.run(), child.exited]), supervision.abandoned]);
      await child.exited;
      pump.close();
      return { outcome: mapOutcome(exitStatus(child), supervision.stopper) };
    } finally {
      this.#timers.clearTimeout(timer);
      req.signal?.removeEventListener("abort", onAbort);
      pump.close();
      supervision.dispose();
    }
  }
}

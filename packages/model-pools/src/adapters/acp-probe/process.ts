import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WorkerAgent } from "../../domain/values.ts";
import { ProbeFailure } from "./map-error.ts";
import { fileSinkStream, guardJsonLines } from "./streams.ts";

const STDERR_LIMIT = 4096;
/** After exit, how long the session may still settle from output already buffered. */
const EXIT_GRACE_MS = 100;
const STDOUT_DRAIN_CAP_MS = 500;

export type AgentProcess = {
  readonly cwd: string;
  readonly stdin: WritableStream<Uint8Array>;
  readonly stdout: ReadableStream<Uint8Array>;
  /** Rejects with `protocol-error` when the process exits or prints a non-JSON stdout line. */
  readonly failed: Promise<never>;
  stderrTail(): string;
  /** Kills the process and removes its temporary directory. Safe to call twice. */
  dispose(): Promise<void>;
};

/** Starts the agent in a fresh empty temp dir; spawn failures become `start-failed`. */
export async function startAgentProcess(
  agent: WorkerAgent,
  onSpawn?: (cwd: string) => void,
): Promise<AgentProcess> {
  const cwd = await mkdtemp(join(tmpdir(), "livespec-probe-"));
  onSpawn?.(cwd);
  let proc: Bun.Subprocess<"pipe", "pipe", "pipe">;
  try {
    proc = Bun.spawn([agent.command, ...agent.args], {
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
      cwd,
      // Own process group, so dispose can kill wrappers' grandchildren too (POSIX only).
      detached: true,
    });
  } catch (cause) {
    await rm(cwd, { recursive: true, force: true });
    const reason = cause instanceof Error ? cause.message : String(cause);
    throw new ProbeFailure("start-failed", `cannot start ${agent.command}: ${reason}`);
  }

  let stderr = "";
  void drainStderr(proc.stderr, (text) => {
    stderr = (stderr + text).slice(-STDERR_LIMIT);
  });

  let reportGarbage: (failure: ProbeFailure) => void = () => {};
  const garbage = new Promise<never>((_, reject) => {
    reportGarbage = reject;
  });
  const stdout = guardJsonLines(proc.stdout, reportGarbage);
  // Exit is only a failure if the session has not settled from output the agent already wrote.
  const exited = proc.exited.then(async (code): Promise<never> => {
    await Promise.race([stdout.ended, sleep(STDOUT_DRAIN_CAP_MS)]);
    await sleep(EXIT_GRACE_MS);
    throw new ProbeFailure("protocol-error", `agent exited with code ${code}`);
  });
  const failed = Promise.race([exited, garbage]);
  failed.catch(() => {});

  return {
    cwd,
    stdin: fileSinkStream(proc.stdin),
    stdout: stdout.readable,
    failed,
    stderrTail: () => stderr,
    async dispose() {
      killGroup(proc);
      await proc.exited;
      await rm(cwd, { recursive: true, force: true });
    },
  };
}

/** SIGKILLs the whole process group; falls back to the direct child if the group is gone. */
function killGroup(proc: Bun.Subprocess): void {
  try {
    process.kill(-proc.pid, "SIGKILL");
  } catch {
    proc.kill("SIGKILL");
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function drainStderr(stream: ReadableStream<Uint8Array>, append: (text: string) => void) {
  const decoder = new TextDecoder();
  try {
    for await (const chunk of stream) append(decoder.decode(chunk, { stream: true }));
  } catch {
    // The process is gone; whatever was captured is enough.
  }
}

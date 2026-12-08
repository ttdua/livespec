import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WorkerAgent } from "../../domain/values.ts";
import { ProbeFailure } from "./map-error.ts";

const STDERR_LIMIT = 4096;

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
export async function startAgentProcess(agent: WorkerAgent): Promise<AgentProcess> {
  const cwd = await mkdtemp(join(tmpdir(), "livespec-probe-"));
  let proc: Bun.Subprocess<"pipe", "pipe", "pipe">;
  try {
    proc = Bun.spawn([agent.command, ...agent.args], {
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
      cwd,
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
  const exited = proc.exited.then((code): never => {
    throw new ProbeFailure("protocol-error", `agent exited with code ${code}`);
  });
  const failed = Promise.race([exited, garbage]);
  failed.catch(() => {});

  return {
    cwd,
    stdin: fileSinkStream(proc.stdin),
    stdout: proc.stdout.pipeThrough(jsonLineGuard(reportGarbage)),
    failed,
    stderrTail: () => stderr,
    async dispose() {
      proc.kill("SIGKILL");
      await proc.exited;
      await rm(cwd, { recursive: true, force: true });
    },
  };
}

async function drainStderr(stream: ReadableStream<Uint8Array>, append: (text: string) => void) {
  const decoder = new TextDecoder();
  try {
    for await (const chunk of stream) append(decoder.decode(chunk, { stream: true }));
  } catch {
    // The process is gone; whatever was captured is enough.
  }
}

function fileSinkStream(sink: Bun.FileSink): WritableStream<Uint8Array> {
  return new WritableStream<Uint8Array>({
    async write(chunk) {
      sink.write(chunk);
      await sink.flush();
    },
    async close() {
      await sink.end();
    },
  });
}

/** Passes bytes through and reports the first complete stdout line that is not JSON. */
function jsonLineGuard(onGarbage: (failure: ProbeFailure) => void) {
  const decoder = new TextDecoder();
  let pending = "";
  const check = (line: string) => {
    const text = line.trim();
    if (text === "") return;
    try {
      JSON.parse(text);
    } catch {
      onGarbage(
        new ProbeFailure("protocol-error", `agent wrote non-JSON to stdout: ${text.slice(0, 200)}`),
      );
    }
  };
  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      pending += decoder.decode(chunk, { stream: true });
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) check(line);
      controller.enqueue(chunk);
    },
  });
}

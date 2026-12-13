import type { AgentProcess, AgentSpawner } from "./protocol.ts";

const STDERR_LIMIT = 4096;

// Re-implements the probe's spawn and group kill (acp-probe/process.ts), whose helpers are
// private and bound to a temp dir. Debt: extract a shared ACP process helper with #158.

/** Spawns agents with `Bun.spawn` in their own process group (POSIX). */
export const bunSpawner: AgentSpawner = {
  spawn({ command, args, cwd, env }) {
    const proc = Bun.spawn([command, ...args], {
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
      cwd,
      env: { ...env },
      // Own process group, so kill reaches wrappers' grandchildren too.
      detached: true,
    });
    let stderr = "";
    void drain(proc.stderr, (text) => {
      stderr = (stderr + text).slice(-STDERR_LIMIT);
    });
    return {
      stdin: sinkStream(proc.stdin),
      stdout: proc.stdout,
      exited: proc.exited,
      stderrTail: () => stderr,
      async kill() {
        // Once reaped the pid may be reused: no signal then.
        if (proc.exitCode === null && proc.signalCode === null) killGroup(proc);
        await proc.exited;
      },
    };
  },
};

/** SIGKILLs the whole process group; falls back to the direct child if the group is gone. */
function killGroup(proc: Bun.Subprocess): void {
  try {
    process.kill(-proc.pid, "SIGKILL");
  } catch {
    proc.kill("SIGKILL");
  }
}

function sinkStream(sink: Bun.FileSink): WritableStream<Uint8Array> {
  return new WritableStream<Uint8Array>({
    async write(chunk) {
      void sink.write(chunk);
      await sink.flush();
    },
    async close() {
      await sink.end();
    },
  });
}

async function drain(stream: ReadableStream<Uint8Array>, append: (text: string) => void) {
  const decoder = new TextDecoder();
  try {
    for await (const chunk of stream) append(decoder.decode(chunk, { stream: true }));
  } catch {
    // The process is gone; whatever was captured is enough.
  }
}

export type { AgentProcess };

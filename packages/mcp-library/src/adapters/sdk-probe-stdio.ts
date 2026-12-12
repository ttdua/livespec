import type { McpServerSpec } from "@livespec/contracts";
import {
  StdioClientTransport,
  getDefaultEnvironment,
} from "@modelcontextprotocol/sdk/client/stdio.js";

const STDERR_TAIL_BYTES = 4096;

export type StdioSession = {
  readonly transport: StdioClientTransport;
  /** Last bytes the child wrote to stderr. */
  readonly stderrTail: () => string;
  /** SIGKILL the child at once; no-op when it is gone. */
  readonly kill: () => void;
};

/** Builds a stdio transport whose env is the SDK default set plus the spec env only. */
export function openStdio(spec: Extract<McpServerSpec, { transport: "stdio" }>): StdioSession {
  const transport = new StdioClientTransport({
    command: spec.command,
    args: [...spec.args],
    env: { ...getDefaultEnvironment(), ...spec.env },
    stderr: "pipe",
  });
  let tail = Buffer.alloc(0);
  transport.stderr?.on("data", (chunk: Buffer | string) => {
    const next = Buffer.concat([tail, Buffer.from(chunk)]);
    tail = next.subarray(Math.max(0, next.length - STDERR_TAIL_BYTES));
  });
  return {
    transport,
    stderrTail: () => tail.toString("utf8").trim(),
    kill() {
      const pid = transport.pid;
      if (pid === null) return;
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // already gone
      }
    },
  };
}

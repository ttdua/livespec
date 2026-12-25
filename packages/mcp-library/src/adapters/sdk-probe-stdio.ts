import { isRecord, type Logger, type McpServerSpec } from "@livespec/contracts";
import {
  StdioClientTransport,
  getDefaultEnvironment,
} from "@modelcontextprotocol/sdk/client/stdio.js";

const STDERR_TAIL_BYTES = 4096;

export type StdioSession = {
  readonly transport: StdioClientTransport;
  /** Last bytes the child wrote to stderr. */
  readonly stderrTail: () => string;
  /** SIGKILL the child at once; no-op when it is gone, a refused kill is logged. */
  readonly kill: () => void;
};

/** SIGKILLs the process of `server`; a failure other than "no such process" is logged as a warning. */
export function killProcess(pid: number, server: string, logger: Logger): void {
  try {
    process.kill(pid, "SIGKILL");
  } catch (error) {
    const code = isRecord(error) ? error.code : undefined;
    if (code !== "ESRCH") logger.warn("mcp probe process not killed", { server, code });
  }
}

/** Builds a stdio transport whose env is the SDK default set plus the spec env only. */
export function openStdio(
  spec: Extract<McpServerSpec, { transport: "stdio" }>,
  logger: Logger,
): StdioSession {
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
      if (pid !== null) killProcess(pid, spec.name, logger);
    },
  };
}

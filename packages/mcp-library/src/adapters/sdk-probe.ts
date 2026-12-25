import { domainError, err, ok } from "@livespec/contracts";
import type { Async, Logger, McpServerSpec, TimerHandle, Timers } from "@livespec/contracts";
import { systemTimers } from "@livespec/contracts/system";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { McpError } from "@modelcontextprotocol/sdk/types.js";
import type { ToolInfo } from "../domain/values.ts";
import type { McpProbe, ProbeErrorCode } from "../ports.ts";
import { openStdio } from "./sdk-probe-stdio.ts";

type Code = ProbeErrorCode;

class Failure extends Error {
  constructor(
    readonly code: Code,
    message: string,
  ) {
    super(message);
  }
}

const TIMED_OUT = Symbol("timed-out");
const CLOSE_CAP_MS = 2000;

/** Closes the client, giving up after `capMs` (returns false then); the cap timer is always cleared. */
async function closeWithin(client: Client, capMs: number): Promise<boolean> {
  let cap: ReturnType<typeof setTimeout> | undefined;
  const capped = new Promise<boolean>((resolve) => {
    cap = setTimeout(() => resolve(false), capMs);
  });
  try {
    return await Promise.race([
      client.close().then(
        () => true,
        () => true,
      ),
      capped,
    ]);
  } finally {
    clearTimeout(cap);
  }
}

async function listAll(client: Client): Promise<ToolInfo[]> {
  const tools: ToolInfo[] = [];
  let cursor: string | undefined;
  do {
    const page = await client.listTools(cursor === undefined ? {} : { cursor });
    for (const t of page.tools) tools.push({ name: t.name, description: t.description ?? "" });
    cursor = page.nextCursor;
  } while (cursor !== undefined);
  return tools;
}

function describe(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

const CONNECTION_CLOSED = -32000;
const REQUEST_TIMEOUT = -32001;

/**
 * Classifies a failure raised by connect/listTools.
 * - RequestTimeout (-32001) → timeout.
 * - ConnectionClosed (-32000) → start-failed: the child/endpoint went away.
 * - After a successful connect, any other error (JSON-RPC error, raw ZodError from a
 *   malformed result) → protocol-error.
 * - Before connect, a JSON-RPC error → protocol-error; anything else (spawn, network) → start-failed.
 */
function classify(
  e: unknown,
  spec: McpServerSpec,
  stderrTail: string,
  connected: boolean,
): Failure {
  if (e instanceof Failure) return e;
  const detail = stderrTail === "" ? "" : `: ${stderrTail}`;
  if (e instanceof McpError && e.code === REQUEST_TIMEOUT) {
    return new Failure("timeout", `${spec.name} did not answer in time`);
  }
  if (e instanceof McpError && e.code === CONNECTION_CLOSED) {
    return new Failure("start-failed", `${spec.name} exited before answering${detail}`);
  }
  if (e instanceof McpError || connected) {
    return new Failure("protocol-error", `${spec.name}: ${describe(e)}`);
  }
  if (spec.transport === "stdio") {
    return new Failure("start-failed", `cannot start ${spec.command}: ${describe(e)}${detail}`);
  }
  return new Failure("start-failed", `cannot reach ${spec.name}: ${describe(e)}`);
}

async function run(
  spec: McpServerSpec,
  transport: Transport,
  tail: () => string,
  kill: () => void,
  timeoutMs: number,
  timers: Timers,
): Promise<readonly ToolInfo[]> {
  const client = new Client({ name: "livespec-check", version: "1.0.0" });
  let timer: TimerHandle | undefined;
  let connected = false;
  const work = (async () => {
    await client.connect(transport);
    connected = true;
    return listAll(client);
  })();
  work.catch(() => undefined);
  const deadline = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = timers.setTimeout(() => resolve(TIMED_OUT), timeoutMs);
  });
  try {
    const result = await Promise.race([work, deadline]);
    if (result === TIMED_OUT) {
      kill();
      throw new Failure("timeout", `${spec.name} did not answer within ${timeoutMs} ms`);
    }
    return result;
  } catch (e) {
    throw classify(e, spec, tail(), connected);
  } finally {
    timers.clearTimeout(timer);
    if (!(await closeWithin(client, CLOSE_CAP_MS))) kill();
  }
}

/** MCP start check through the official SDK client (stdio and streamable HTTP). */
export function sdkMcpProbe(options: {
  readonly logger: Logger;
  readonly timers?: Timers;
}): McpProbe {
  const timers = options.timers ?? systemTimers;
  return {
    async listTools(spec, o): Async<readonly ToolInfo[], Code> {
      try {
        if (spec.transport === "stdio") {
          const s = openStdio(spec, options.logger);
          return ok(await run(spec, s.transport, s.stderrTail, s.kill, o.timeoutMs, timers));
        }
        const transport = new StreamableHTTPClientTransport(new URL(spec.url), {
          requestInit: { headers: { ...spec.headers } },
        });
        return ok(
          await run(
            spec,
            transport,
            () => "",
            () => undefined,
            o.timeoutMs,
            timers,
          ),
        );
      } catch (e) {
        const f = e instanceof Failure ? e : new Failure("start-failed", describe(e));
        return err(domainError(f.code, f.message));
      }
    },
  };
}

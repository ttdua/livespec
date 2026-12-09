import { domainError, err, ok } from "@livespec/contracts";
import type { Async, McpServerSpec } from "@livespec/contracts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { McpError } from "@modelcontextprotocol/sdk/types.js";
import type { ToolInfo } from "../domain/values.ts";
import type { McpProbe } from "../ports.ts";
import { openStdio } from "./sdk-probe-stdio.ts";

type Code = "start-failed" | "timeout" | "protocol-error";

class Failure extends Error {
  constructor(
    readonly code: Code,
    message: string,
  ) {
    super(message);
  }
}

const TIMED_OUT = Symbol("timed-out");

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

/** Classifies a failure raised by connect/listTools once the child has started. */
function classify(e: unknown, spec: McpServerSpec, stderrTail: string): Failure {
  if (e instanceof Failure) return e;
  const detail = stderrTail === "" ? "" : `: ${stderrTail}`;
  if (e instanceof McpError && e.code !== -32000) {
    return new Failure("protocol-error", `${spec.name}: ${e.message}`);
  }
  if (e instanceof McpError) {
    return new Failure("start-failed", `${spec.name} exited before answering${detail}`);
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
): Promise<readonly ToolInfo[]> {
  const client = new Client({ name: "livespec-check", version: "1.0.0" });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const work = (async () => {
    await client.connect(transport);
    return listAll(client);
  })();
  work.catch(() => undefined);
  const deadline = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), timeoutMs);
  });
  try {
    const result = await Promise.race([work, deadline]);
    if (result === TIMED_OUT) {
      kill();
      throw new Failure("timeout", `${spec.name} did not answer within ${timeoutMs} ms`);
    }
    return result;
  } catch (e) {
    throw classify(e, spec, tail());
  } finally {
    clearTimeout(timer);
    await Promise.race([client.close().catch(() => undefined), Bun.sleep(2000)]);
  }
}

/** MCP start check through the official SDK client (stdio and streamable HTTP). */
export function sdkMcpProbe(): McpProbe {
  return {
    async listTools(spec, o): Async<readonly ToolInfo[], Code> {
      try {
        if (spec.transport === "stdio") {
          const s = openStdio(spec);
          return ok(await run(spec, s.transport, s.stderrTail, s.kill, o.timeoutMs));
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
          ),
        );
      } catch (e) {
        const f = e instanceof Failure ? e : new Failure("start-failed", describe(e));
        return err(domainError(f.code, f.message));
      }
    },
  };
}

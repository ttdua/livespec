import {
  client,
  ndJsonStream,
  PROTOCOL_VERSION,
  RequestError,
  type ClientContext,
  type ContentBlock,
  type LoadSessionRequest,
  type McpServer,
} from "@agentclientprotocol/sdk";
import {
  AcpRequestError,
  type AcpSessionProtocol,
  type AgentUpdate,
  type PermissionAnswer,
  type PermissionAsk,
  type RequestMeta,
} from "../protocol.ts";
import {
  agentInfoOf,
  agentUpdateOf,
  configOptionsOf,
  mcpServerOf,
  modesOf,
  permissionAskOf,
  steeringOutcome,
} from "./decode.ts";

type UpdateListener = (sessionId: string, u: AgentUpdate) => void;
type PermissionHandler = (sessionId: string, ask: PermissionAsk) => Promise<PermissionAnswer>;

const STEERING_METHOD = "_session/steering";

/** Host opt-in sent on every steering request: a turn-less session answers `promptRequired`. */
export const STEERING_IDLE_META = { steering: { idleBehavior: "promptRequired" } } as const;

/** Re-throws SDK and transport failures as `AcpRequestError`, keeping the JSON-RPC code. */
async function call<T>(method: string, f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (cause) {
    const code = cause instanceof RequestError ? cause.code : undefined;
    const reason = cause instanceof Error ? cause.message : String(cause);
    throw new AcpRequestError(`${method} failed: ${reason}`, code, { cause });
  }
}

const textBlocks = (blocks: readonly string[]): ContentBlock[] =>
  blocks.map((text) => ({ type: "text", text }));

const metaOf = (meta: Readonly<Record<string, unknown>> | undefined) =>
  meta === undefined ? {} : { _meta: { ...meta } };

/** ACP v1 over a byte stream pair, with the SDK `client()` side. */
export function connectV1(
  stdin: WritableStream<Uint8Array>,
  stdout: ReadableStream<Uint8Array>,
): AcpSessionProtocol {
  const listeners: UpdateListener[] = [];
  let permission: PermissionHandler = async () => ({ outcome: "cancelled" });

  const app = client()
    .onNotification("session/update", ({ params }) => {
      const update = agentUpdateOf(params.update);
      if (update === undefined) return;
      for (const f of listeners) f(params.sessionId, update);
    })
    .onRequest("session/request_permission", async ({ params }) => ({
      outcome: await permission(params.sessionId, permissionAskOf(params.toolCall, params.options)),
    }))
    .onRequest("*", ({ method }) => {
      throw RequestError.methodNotFound(method);
    });
  const connection = app.connect(ndJsonStream(stdin, stdout));
  const agent: ClientContext = connection.agent;
  const servers = (specs: Parameters<typeof mcpServerOf>[0][]): McpServer[] =>
    specs.map(mcpServerOf);

  return {
    initialize: () =>
      call("initialize", async () =>
        agentInfoOf(
          await agent.request("initialize", {
            protocolVersion: PROTOCOL_VERSION,
            clientCapabilities: {},
          }),
        ),
      ),
    newSession: (p) =>
      call("session/new", async () => {
        const r = await agent.request("session/new", {
          cwd: p.cwd,
          mcpServers: servers([...p.mcpServers]),
          ...metaOf(p.meta),
        });
        return {
          sessionId: r.sessionId,
          configOptions: configOptionsOf(r.configOptions),
          mode: modesOf(r.modes),
        };
      }),
    resumeSession: (p) =>
      call(`session/${p.via}`, async () => {
        const params: LoadSessionRequest = {
          sessionId: p.sessionId,
          cwd: p.cwd,
          mcpServers: servers([...p.mcpServers]),
          ...metaOf(p.meta),
        };
        const r =
          p.via === "resume"
            ? await agent.request("session/resume", params)
            : await agent.request("session/load", params);
        return {
          sessionId: p.sessionId,
          configOptions: configOptionsOf(r.configOptions),
          mode: modesOf(r.modes),
        };
      }),
    prompt: (sessionId, blocks, meta) =>
      call("session/prompt", async () => {
        const r = await agent.request("session/prompt", {
          sessionId,
          prompt: textBlocks(blocks),
          ...metaOf(meta),
        });
        return { stopReason: r.stopReason, response: r };
      }),
    steer: (sessionId, blocks, meta: RequestMeta) =>
      call(STEERING_METHOD, async () => {
        const answer = await agent.request<unknown, unknown>(STEERING_METHOD, {
          sessionId,
          prompt: textBlocks(blocks),
          _meta: { ...meta, ...STEERING_IDLE_META },
        });
        const outcome = steeringOutcome(answer);
        if (outcome === undefined) throw new Error("unexpected steering answer");
        return outcome;
      }),
    setOption: (sessionId, configId, value) =>
      call("session/set_config_option", async () => {
        const r = await agent.request("session/set_config_option", { sessionId, configId, value });
        return configOptionsOf(r.configOptions);
      }),
    setMode: (sessionId, modeId) =>
      call("session/set_mode", async () => {
        await agent.request("session/set_mode", { sessionId, modeId });
      }),
    cancel: (sessionId) =>
      call("session/cancel", () => agent.notify("session/cancel", { sessionId })),
    close: (sessionId) =>
      call("session/close", async () => {
        await agent.request("session/close", { sessionId });
      }),
    onUpdate: (f) => {
      listeners.push(f);
    },
    onPermission: (f) => {
      permission = f;
    },
    dispose: () => connection.close(),
  };
}

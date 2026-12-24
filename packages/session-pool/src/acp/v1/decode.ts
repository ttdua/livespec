import type {
  InitializeResponse,
  McpServer,
  SessionModeState,
  SessionConfigOption,
  SessionUpdate,
  ToolCallContent,
  ToolCallUpdate,
} from "@agentclientprotocol/sdk";
import type { FileDiff, McpServerSpec } from "@livespec/contracts";
import * as v from "valibot";
import type {
  AgentInfo,
  AgentUpdate,
  ConfigOption,
  PermissionAsk,
  SessionModes,
  SteeringOutcome,
} from "../protocol.ts";

const steeringMeta = v.object({ steering: v.object({ supported: v.literal(true) }) });
/** `reason` is accepted and not interpreted (design D1): a new reason must not turn steering off. */
const steeringAnswer = v.variant("outcome", [
  v.object({ outcome: v.literal("injected") }),
  v.object({ outcome: v.literal("promptRequired"), reason: v.optional(v.string()) }),
  v.object({ outcome: v.literal("startedNewTurn") }),
]);

export function agentInfoOf(init: InitializeResponse): AgentInfo {
  const caps = init.agentCapabilities;
  return {
    name: init.agentInfo?.name,
    steering: v.is(steeringMeta, init._meta),
    loadSession: caps?.loadSession === true,
    resume: (caps?.sessionCapabilities?.resume ?? undefined) !== undefined,
    close: (caps?.sessionCapabilities?.close ?? undefined) !== undefined,
    mcpHttp: caps?.mcpCapabilities?.http === true,
  };
}

const WIRE_TO_OUTCOME = {
  injected: "steered",
  promptRequired: "prompt-required",
  startedNewTurn: "started-new-turn",
} as const satisfies Record<string, SteeringOutcome>;

/** Decodes the untyped `_session/steering` answer; anything else is a protocol error. */
export function steeringOutcome(answer: unknown): SteeringOutcome | undefined {
  const parsed = v.safeParse(steeringAnswer, answer);
  return parsed.success ? WIRE_TO_OUTCOME[parsed.output.outcome] : undefined;
}

export function configOptionsOf(
  options: readonly SessionConfigOption[] | null | undefined,
): ConfigOption[] {
  const out: ConfigOption[] = [];
  for (const o of options ?? []) {
    const category = o.category ?? undefined;
    if (o.type !== "select" || category === undefined) continue;
    const values = o.options.flatMap((entry) =>
      "value" in entry ? [entry.value] : entry.options.map((x) => x.value),
    );
    out.push({ id: o.id, category, current: o.currentValue, values });
  }
  return out;
}

export function modesOf(state: SessionModeState | null | undefined): SessionModes | undefined {
  if (state === null || state === undefined) return undefined;
  return { current: state.currentModeId, available: state.availableModes.map((m) => m.id) };
}

function diffsOf(content: readonly ToolCallContent[]): FileDiff[] {
  return content.flatMap((c) => {
    if (c.type !== "diff") return [];
    const oldText = c.oldText ?? undefined;
    return [{ path: c.path, ...(oldText === undefined ? {} : { oldText }), newText: c.newText }];
  });
}

function outputOf(content: readonly ToolCallContent[]): string | undefined {
  const texts = content.flatMap((c) =>
    c.type === "content" && c.content.type === "text" ? [c.content.text] : [],
  );
  const joined = texts.join("\n");
  return joined === "" ? undefined : joined;
}

/** Maps a `session/update`; updates the adapter does not report are `undefined`. */
export function agentUpdateOf(u: SessionUpdate): AgentUpdate | undefined {
  if (u.sessionUpdate === "agent_message_chunk") {
    return u.content.type === "text" ? { kind: "message", text: u.content.text } : undefined;
  }
  if (u.sessionUpdate === "tool_call" || u.sessionUpdate === "tool_call_update") {
    const content = u.content ?? [];
    return {
      kind: "tool-call",
      id: u.toolCallId,
      title: u.title ?? undefined,
      status: u.status ?? undefined,
      diffs: diffsOf(content),
      output: outputOf(content),
    };
  }
  return undefined;
}

/** Only the title, kind and locations: arguments never leave this module. */
export function permissionAskOf(
  toolCall: ToolCallUpdate,
  options: readonly { optionId: string; kind: string }[],
): PermissionAsk {
  return {
    title: toolCall.title ?? undefined,
    toolKind: toolCall.kind ?? undefined,
    locations: (toolCall.locations ?? []).map((l) => l.path),
    options: options.map((o) => ({ id: o.optionId, kind: o.kind })),
  };
}

const pairs = (r: Readonly<Record<string, string>> | undefined) =>
  Object.entries(r ?? {}).map(([name, value]) => ({ name, value }));

export function mcpServerOf(s: McpServerSpec): McpServer {
  if (s.transport === "http") {
    return { type: "http", name: s.name, url: s.url, headers: pairs(s.headers) };
  }
  return { name: s.name, command: s.command, args: [...s.args], env: pairs(s.env) };
}

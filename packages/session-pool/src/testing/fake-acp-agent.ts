// Scriptable fake ACP v1 agent. Run as `bun fake-acp-agent.ts <scenario.json>`.
// Every received request and notification is appended to `record` (JSONL); lines appended to
// `control` after start-up (`{"finish": {"usage"?: {...}}}`) end a held prompt.
import { appendFileSync, existsSync, readFileSync, statSync } from "node:fs";
import {
  agent,
  ndJsonStream,
  RequestError,
  type AgentContext,
  type RequestPermissionRequest,
  type SessionConfigOption,
} from "@agentclientprotocol/sdk";
import * as v from "valibot";

const TOOL_KINDS = ["read", "edit", "delete", "move", "search", "execute", "other"] as const;
const OPTION_KINDS = ["allow_once", "allow_always", "reject_once", "reject_always"] as const;
const STOP_REASONS = [
  "end_turn",
  "max_tokens",
  "max_turn_requests",
  "refusal",
  "cancelled",
] as const;
const usageSchema = v.record(v.string(), v.number());
const turnSchema = v.object({
  messages: v.optional(v.array(v.string())),
  tools: v.optional(
    v.array(
      v.object({ id: v.string(), title: v.string(), status: v.picklist(["completed", "failed"]) }),
    ),
  ),
  permissions: v.optional(
    v.array(
      v.object({
        title: v.string(),
        kind: v.picklist(TOOL_KINDS),
        locations: v.array(v.string()),
        options: v.array(v.object({ id: v.string(), kind: v.picklist(OPTION_KINDS) })),
      }),
    ),
  ),
  usage: v.optional(usageSchema),
  piUsage: v.optional(usageSchema),
  stopReason: v.optional(v.picklist(STOP_REASONS)),
  /** `true`: wait for a control `finish` or a cancel; `"steer"`: end after a steering request. */
  hold: v.optional(v.union([v.literal(true), v.literal("steer")])),
  error: v.optional(v.object({ code: v.number(), message: v.string() })),
  exit: v.optional(v.number()),
});
type Turn = v.InferOutput<typeof turnSchema>;

const scenarioSchema = v.object({
  record: v.string(),
  control: v.optional(v.string()),
  agentInfo: v.optional(v.object({ name: v.string() })),
  capabilities: v.optional(
    v.object({
      steering: v.optional(v.boolean()),
      loadSession: v.optional(v.boolean()),
      resume: v.optional(v.boolean()),
      close: v.optional(v.boolean()),
      mcpHttp: v.optional(v.boolean()),
    }),
  ),
  configOptions: v.optional(
    v.array(
      v.object({
        id: v.string(),
        category: v.string(),
        current: v.string(),
        values: v.array(v.string()),
      }),
    ),
  ),
  sessionId: v.optional(v.string()),
  turns: v.optional(v.array(turnSchema)),
  defaultTurn: v.optional(turnSchema),
  replay: v.optional(v.array(v.string())),
  exitDuring: v.optional(v.string()),
  steeringError: v.optional(v.number()),
  resumeError: v.optional(v.boolean()),
});
type Scenario = v.InferOutput<typeof scenarioSchema>;

/** The scenario file format, for tests that write one. */
export type FakeAcpScenario = v.InferInput<typeof scenarioSchema>;
export type FakeAcpTurn = v.InferInput<typeof turnSchema>;

const scenarioPath = process.argv[2];
if (scenarioPath === undefined) throw new Error("scenario path required");
const scenario: Scenario = v.parse(
  v.pipe(v.string(), v.parseJson(), scenarioSchema),
  readFileSync(scenarioPath, "utf8"),
);
const caps = scenario.capabilities ?? {};

const record = (entry: unknown) => appendFileSync(scenario.record, `${JSON.stringify(entry)}\n`);
record({ start: { pid: process.pid, cwd: process.cwd(), env: { ...process.env } } });

const options = (scenario.configOptions ?? []).map((o) => ({ ...o }));
function configOptions(): SessionConfigOption[] {
  return options.map((o) => ({
    id: o.id,
    name: o.id,
    type: "select",
    category: o.category,
    currentValue: o.current,
    options: o.values.map((value) => ({ value, name: value })),
  }));
}

type Finish = { stopReason?: (typeof STOP_REASONS)[number]; usage?: unknown };
type Inflight = { readonly turn: Turn; finish(r: Finish): void };
let inflight: Inflight | undefined;
let promptCount = 0;

// Control lines appended after start-up finish the held prompt.
let controlOffset =
  scenario.control !== undefined && existsSync(scenario.control)
    ? statSync(scenario.control).size
    : 0;
const finishLine = v.object({ finish: v.object({ usage: v.optional(usageSchema) }) });
setInterval(() => {
  if (scenario.control === undefined || !existsSync(scenario.control)) return;
  const text = readFileSync(scenario.control, "utf8");
  if (text.length <= controlOffset) return;
  const fresh = text.slice(controlOffset);
  const end = fresh.lastIndexOf("\n");
  if (end < 0) return;
  controlOffset += end + 1;
  for (const line of fresh.slice(0, end).split("\n")) {
    const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), finishLine), line);
    if (parsed.success && inflight !== undefined) {
      inflight.finish(
        parsed.output.finish.usage === undefined ? {} : { usage: parsed.output.finish.usage },
      );
    }
  }
}, 5);

const exitIf = (method: string) => {
  if (scenario.exitDuring === method) process.exit(4);
};

const raw = (p: unknown) => p;

async function playTurn(client: AgentContext, sessionId: string, turn: Turn) {
  for (const text of turn.messages ?? []) {
    await client.notify("session/update", {
      sessionId,
      update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } },
    });
  }
  for (const tool of turn.tools ?? []) {
    await client.notify("session/update", {
      sessionId,
      update: {
        sessionUpdate: "tool_call",
        toolCallId: tool.id,
        title: tool.title,
        status: "pending",
      },
    });
    await client.notify("session/update", {
      sessionId,
      update: { sessionUpdate: "tool_call_update", toolCallId: tool.id, status: tool.status },
    });
  }
  for (const p of turn.permissions ?? []) {
    const request: RequestPermissionRequest = {
      sessionId,
      toolCall: {
        toolCallId: `perm-${p.title}`,
        title: p.title,
        kind: p.kind,
        locations: p.locations.map((path) => ({ path })),
        rawInput: { secret: "arguments-must-not-leak" },
      },
      options: p.options.map((o) => ({
        optionId: o.id,
        name: o.id,
        kind: o.kind,
      })),
    };
    const answer = await client.request("session/request_permission", request);
    record({ method: "permission-answer", params: answer.outcome });
  }
}

function answerOf(turn: Turn, finish: Finish) {
  const usage = finish.usage ?? turn.usage;
  return {
    stopReason: finish.stopReason ?? turn.stopReason ?? "end_turn",
    ...(usage === undefined ? {} : { usage }),
    ...(turn.piUsage === undefined ? {} : { _meta: { piAcp: { usage: turn.piUsage } } }),
  };
}

const app = agent()
  .onRequest("initialize", raw, ({ params }) => {
    record({ method: "initialize", params });
    exitIf("initialize");
    return {
      protocolVersion: 1,
      ...(scenario.agentInfo === undefined
        ? {}
        : { agentInfo: { ...scenario.agentInfo, version: "0" } }),
      agentCapabilities: {
        loadSession: caps.loadSession === true,
        mcpCapabilities: { http: caps.mcpHttp === true },
        sessionCapabilities: {
          ...(caps.resume === true ? { resume: {} } : {}),
          ...(caps.close === true ? { close: {} } : {}),
        },
      },
      ...(caps.steering === true ? { _meta: { steering: { supported: true } } } : {}),
    };
  })
  .onRequest("session/new", raw, ({ params }) => {
    record({ method: "session/new", params });
    exitIf("session/new");
    return { sessionId: scenario.sessionId ?? "agent-session-1", configOptions: configOptions() };
  })
  .onRequest("session/resume", ({ params }) => {
    record({ method: "session/resume", params });
    if (scenario.resumeError === true) throw RequestError.internalError(undefined, "cannot resume");
    return { configOptions: configOptions() };
  })
  .onRequest("session/load", async ({ client, params }) => {
    record({ method: "session/load", params });
    if (scenario.resumeError === true) throw RequestError.internalError(undefined, "cannot load");
    for (const text of scenario.replay ?? []) {
      await client.notify("session/update", {
        sessionId: params.sessionId,
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } },
      });
    }
    return { configOptions: configOptions() };
  })
  .onRequest("session/set_config_option", ({ params }) => {
    record({ method: "session/set_config_option", params });
    const option = options.find((o) => o.id === params.configId);
    const value = String(params.value);
    if (option === undefined || !option.values.includes(value)) {
      throw RequestError.invalidParams(params, "unknown option value");
    }
    option.current = value;
    return { configOptions: configOptions() };
  })
  .onRequest("session/prompt", async ({ client, params }) => {
    record({ method: "session/prompt", params });
    const turn = scenario.turns?.[promptCount] ?? scenario.defaultTurn ?? {};
    promptCount += 1;
    if (turn.exit !== undefined) process.exit(turn.exit);
    let finish: (r: Finish) => void = () => {};
    const done = new Promise<Finish>((resolve) => {
      finish = resolve;
    });
    inflight = { turn, finish };
    try {
      await playTurn(client, params.sessionId, turn);
      if (turn.error !== undefined) throw new RequestError(turn.error.code, turn.error.message);
      const result = turn.hold === undefined ? {} : await done;
      return answerOf(turn, result);
    } finally {
      inflight = undefined;
    }
  })
  .onRequest("_session/steering", raw, ({ params }) => {
    record({ method: "_session/steering", params });
    if (scenario.steeringError !== undefined) {
      throw new RequestError(scenario.steeringError, "steering refused");
    }
    if (inflight === undefined) return { outcome: "prompt-required" };
    if (inflight.turn.hold === "steer") {
      const current = inflight;
      setTimeout(() => current.finish({}), 10);
    }
    return { outcome: "steered" };
  })
  .onRequest("session/close", ({ params }) => {
    record({ method: "session/close", params });
    return {};
  })
  .onNotification("session/cancel", ({ params }) => {
    record({ method: "session/cancel", params });
    inflight?.finish({ stopReason: "cancelled" });
  });

const output = new WritableStream<Uint8Array>({
  write(chunk) {
    process.stdout.write(chunk);
  },
});
app.connect(ndJsonStream(output, Bun.stdin.stream()));

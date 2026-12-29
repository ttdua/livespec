// Scriptable fake ACP v1 agent, started through `fakeAcpAgentCommand` (`bun -e`, which calls
// `runFakeAcpAgent` with the scenario path, so the script reads no argv).
// Every received request and notification is appended to `record` (JSONL); lines appended to
// `control` after start-up (`{"finish": {"usage"?: {...}}}`) end one held prompt each, in order; a
// `finish` read while no held prompt waits is kept for the next one.
import { appendFileSync, existsSync, readFileSync, statSync } from "node:fs";
import {
  agent,
  ndJsonStream,
  RequestError,
  type AgentApp,
  type AgentContext,
  type RequestPermissionRequest,
  type SessionConfigOption,
  type SessionUpdate,
  type ToolCallContent,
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
      v.object({
        id: v.string(),
        title: v.string(),
        status: v.picklist(["completed", "failed"]),
        /** `content` of the `tool_call`, of a following `in_progress` update and of the last one. */
        content: v.optional(v.array(v.custom<ToolCallContent>(() => true))),
        progress: v.optional(v.array(v.custom<ToolCallContent>(() => true))),
        result: v.optional(v.array(v.custom<ToolCallContent>(() => true))),
      }),
    ),
  ),
  permissions: v.optional(
    v.array(
      v.object({
        title: v.string(),
        kind: v.picklist(TOOL_KINDS),
        locations: v.array(v.string()),
        /** Sent as the request's `_meta`. */
        meta: v.optional(v.record(v.string(), v.unknown())),
        options: v.array(v.object({ id: v.string(), kind: v.picklist(OPTION_KINDS) })),
      }),
    ),
  ),
  usage: v.optional(usageSchema),
  piUsage: v.optional(usageSchema),
  stopReason: v.optional(v.picklist(STOP_REASONS)),
  /**
   * `true`: wait for a control `finish` or a cancel; `{ steer }`: end once the steering request
   * whose prompt text contains `steer` is answered.
   */
  hold: v.optional(
    v.union([v.literal(true), v.object({ steer: v.pipe(v.string(), v.minLength(1)) })]),
  ),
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
  /** Session modes the agent answers with; `session/set_mode` changes the current one. */
  modes: v.optional(v.object({ current: v.string(), available: v.array(v.string()) })),
  setModeError: v.optional(v.boolean()),
  closeError: v.optional(v.boolean()),
  sessionId: v.optional(v.string()),
  turns: v.optional(v.array(turnSchema)),
  defaultTurn: v.optional(turnSchema),
  replay: v.optional(v.array(v.string())),
  exitDuring: v.optional(v.string()),
  /** Session setup, close and steering methods that are recorded and never answered. */
  silentOn: v.optional(v.array(v.string())),
  steeringError: v.optional(v.number()),
  /** Raw answer returned during a turn instead of `injected`. */
  steeringReply: v.optional(v.unknown()),
  resumeError: v.optional(v.boolean()),
});
type Scenario = v.InferOutput<typeof scenarioSchema>;

/** The scenario file format, for tests that write one. */
export type FakeAcpScenario = v.InferInput<typeof scenarioSchema>;
export type FakeAcpTurn = v.InferInput<typeof turnSchema>;

type Finish = { stopReason?: (typeof STOP_REASONS)[number]; usage?: unknown };
type Inflight = { readonly turn: Turn; finished: boolean; finish(r: Finish): void };

/** Mutable state of one fake agent process: options, the prompt in flight, the record file. */
class FakeAgentState {
  readonly scenario: Scenario;
  readonly #options: { id: string; category: string; current: string; values: string[] }[];
  inflight: Inflight | undefined;
  /** The named steering request (JSON-RPC id) and the turn its written answer ends. */
  pendingEnd: { id: string | number | null; turn: Inflight } | undefined;
  /** Control finishes no held prompt has taken yet, oldest first. */
  readonly #keptFinishes: Finish[] = [];
  #prompts = 0;
  #mode: string | undefined;

  constructor(scenario: Scenario) {
    this.scenario = scenario;
    this.#mode = scenario.modes?.current;
    this.#options = (scenario.configOptions ?? []).map((o) => ({ ...o, values: [...o.values] }));
  }

  record(entry: unknown): void {
    appendFileSync(this.scenario.record, `${JSON.stringify(entry)}\n`);
  }

  exitIf(method: string): void {
    if (this.scenario.exitDuring === method) process.exit(4);
  }

  /** Never resolves for a method of `silentOn`. */
  async answering(method: string): Promise<void> {
    if (this.scenario.silentOn?.includes(method) === true) await new Promise<never>(() => {});
  }

  nextTurn(): Turn {
    const turn = this.scenario.turns?.[this.#prompts] ?? this.scenario.defaultTurn ?? {};
    this.#prompts += 1;
    return turn;
  }

  /** Puts `turn` in flight and returns its end; a held turn takes the oldest kept finish. */
  startTurn(turn: Turn): Promise<Finish> {
    const { promise, resolve } = Promise.withResolvers<Finish>();
    const inflight: Inflight = {
      turn,
      finished: false,
      finish(r) {
        inflight.finished = true;
        resolve(r);
      },
    };
    this.inflight = inflight;
    const kept = turn.hold === undefined ? undefined : this.#keptFinishes.shift();
    if (kept !== undefined) inflight.finish(kept);
    return promise;
  }

  /** Ends the waiting held prompt. The control file races stdin, so an early finish is kept. */
  finishHeld(finish: Finish): void {
    const current = this.inflight;
    if (current === undefined || current.turn.hold === undefined || current.finished) {
      this.#keptFinishes.push(finish);
      return;
    }
    current.finish(finish);
  }

  setOption(configId: string, value: string): boolean {
    const option = this.#options.find((o) => o.id === configId);
    if (option === undefined || !option.values.includes(value)) return false;
    option.current = value;
    return true;
  }

  setMode(modeId: string): void {
    this.#mode = modeId;
  }

  /** The `modes` field of a session answer; empty when the scenario has none. */
  modes() {
    const modes = this.scenario.modes;
    if (modes === undefined || this.#mode === undefined) return {};
    return {
      modes: {
        currentModeId: this.#mode,
        availableModes: modes.available.map((id) => ({ id, name: id })),
      },
    };
  }

  configOptions(): SessionConfigOption[] {
    return this.#options.map((o) => ({
      id: o.id,
      name: o.id,
      type: "select",
      category: o.category,
      currentValue: o.current,
      options: o.values.map((value) => ({ value, name: value })),
    }));
  }
}

const finishLine = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({ finish: v.object({ usage: v.optional(usageSchema) }) }),
);

/** Polls the control file; each `finish` line appended after start-up ends one held prompt. */
function watchControl(state: FakeAgentState): void {
  const path = state.scenario.control;
  if (path === undefined) return;
  let offset = existsSync(path) ? statSync(path).size : 0;
  setInterval(() => {
    if (!existsSync(path)) return;
    const fresh = readFileSync(path, "utf8").slice(offset);
    const end = fresh.lastIndexOf("\n");
    if (end < 0) return;
    offset += end + 1;
    for (const line of fresh.slice(0, end).split("\n")) {
      const parsed = v.safeParse(finishLine, line);
      if (!parsed.success) continue;
      const { usage } = parsed.output.finish;
      state.record({ method: "control/finish", params: parsed.output.finish });
      state.finishHeld(usage === undefined ? {} : { usage });
    }
  }, 5);
}

const text = (sessionId: string, t: string) => ({
  sessionId,
  update: {
    sessionUpdate: "agent_message_chunk" as const,
    content: { type: "text" as const, text: t },
  },
});

async function playTools(client: AgentContext, sessionId: string, turn: Turn) {
  for (const tool of turn.tools ?? []) {
    const { id: toolCallId, title, status, content, progress, result } = tool;
    const notify = (update: SessionUpdate) =>
      client.notify("session/update", { sessionId, update });
    await notify({
      sessionUpdate: "tool_call",
      toolCallId,
      title,
      status: "pending",
      ...(content === undefined ? {} : { content }),
    });
    if (progress !== undefined) {
      await notify({
        sessionUpdate: "tool_call_update",
        toolCallId,
        status: "in_progress",
        content: progress,
      });
    }
    await notify({
      sessionUpdate: "tool_call_update",
      toolCallId,
      status,
      rawInput: { argument: "tool-data-marker" },
      rawOutput: { output: "tool-data-marker" },
      locations: [{ path: "/tool-data-marker" }],
      ...(result === undefined ? {} : { content: result }),
    });
  }
}

async function playPermissions(
  state: FakeAgentState,
  client: AgentContext,
  sessionId: string,
  turn: Turn,
) {
  for (const p of turn.permissions ?? []) {
    const request: RequestPermissionRequest = {
      sessionId,
      ...(p.meta === undefined ? {} : { _meta: p.meta }),
      toolCall: {
        toolCallId: `perm-${p.title}`,
        title: p.title,
        kind: p.kind,
        locations: p.locations.map((path) => ({ path })),
        rawInput: { secret: "arguments-must-not-leak" },
      },
      options: p.options.map((o) => ({ optionId: o.id, name: o.id, kind: o.kind })),
    };
    const answer = await client.request("session/request_permission", request);
    state.record({ method: "permission-answer", params: answer.outcome });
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

async function runPrompt(state: FakeAgentState, client: AgentContext, sessionId: string) {
  const turn = state.nextTurn();
  if (turn.exit !== undefined) process.exit(turn.exit);
  const done = state.startTurn(turn);
  try {
    for (const t of turn.messages ?? []) await client.notify("session/update", text(sessionId, t));
    await playTools(client, sessionId, turn);
    await playPermissions(state, client, sessionId, turn);
    if (turn.error !== undefined) throw new RequestError(turn.error.code, turn.error.message);
    return answerOf(turn, turn.hold === undefined ? {} : await done);
  } finally {
    state.inflight = undefined;
  }
}

function initializeAnswer(scenario: Scenario) {
  const caps = scenario.capabilities ?? {};
  const info = scenario.agentInfo;
  return {
    protocolVersion: 1,
    ...(info === undefined ? {} : { agentInfo: { ...info, version: "0" } }),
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
}

/** The opt-in a real steering request must carry in `_meta.steering.idleBehavior`. */
function idleBehaviorOf(params: unknown): unknown {
  const meta = (params as { _meta?: { steering?: { idleBehavior?: unknown } } } | undefined)?._meta;
  return meta?.steering?.idleBehavior;
}

/** The text blocks of a steering request's `prompt`, joined. */
function steeredText(params: unknown): string {
  const blocks = (params as { prompt?: unknown } | undefined)?.prompt;
  if (!Array.isArray(blocks)) return "";
  return blocks
    .map((b: unknown) => (b as { text?: unknown } | undefined)?.text)
    .filter((t): t is string => typeof t === "string")
    .join("\n");
}

/** The answer to a steering request, and whether it ends the held turn once it is written. */
function steeringAnswer(state: FakeAgentState, params: unknown) {
  const { steeringError, steeringReply } = state.scenario;
  if (steeringError !== undefined) throw new RequestError(steeringError, "steering refused");
  if (idleBehaviorOf(params) !== "promptRequired") {
    throw RequestError.invalidParams(undefined, "only promptRequired is supported");
  }
  const current = state.inflight;
  if (current === undefined) {
    return { answer: { outcome: "promptRequired", reason: "noRunningTurn" }, endsTurn: false };
  }
  const { hold } = current.turn;
  const answer = steeringReply ?? { outcome: "injected" };
  const injected = (answer as { outcome?: unknown }).outcome === "injected";
  const endsTurn = injected && typeof hold === "object" && steeredText(params).includes(hold.steer);
  return { answer, endsTurn };
}

/** Whether `chunk` (newline-delimited JSON-RPC) holds the response to request `id`. */
export function answersRequest(chunk: string, id: string | number | null): boolean {
  return chunk.split("\n").some((line) => {
    if (line.trim() === "") return false;
    try {
      const message = JSON.parse(line) as { id?: unknown; method?: unknown };
      return message.id === id && message.method === undefined;
    } catch {
      return false;
    }
  });
}

const raw = (p: unknown) => p;

/** Session setup handlers: initialize, new, resume, load, set_config_option, close. */
function sessionHandlers(state: FakeAgentState): AgentApp {
  const { scenario } = state;
  const refuse = () => {
    if (scenario.resumeError === true) throw RequestError.internalError(undefined, "cannot resume");
  };
  return agent()
    .onRequest("initialize", raw, ({ params }) => {
      state.record({ method: "initialize", params });
      state.exitIf("initialize");
      return initializeAnswer(scenario);
    })
    .onRequest("session/new", raw, async ({ params }) => {
      state.record({ method: "session/new", params });
      state.exitIf("session/new");
      await state.answering("session/new");
      return {
        sessionId: scenario.sessionId ?? "agent-session-1",
        configOptions: state.configOptions(),
        ...state.modes(),
      };
    })
    .onRequest("session/resume", async ({ params }) => {
      state.record({ method: "session/resume", params });
      await state.answering("session/resume");
      refuse();
      return { configOptions: state.configOptions(), ...state.modes() };
    })
    .onRequest("session/load", async ({ client, params }) => {
      state.record({ method: "session/load", params });
      refuse();
      for (const t of scenario.replay ?? []) {
        await client.notify("session/update", text(params.sessionId, t));
      }
      return { configOptions: state.configOptions(), ...state.modes() };
    })
    .onRequest("session/set_mode", ({ params }) => {
      state.record({ method: "session/set_mode", params });
      state.exitIf("session/set_mode");
      if (scenario.setModeError === true) throw RequestError.internalError(undefined, "no mode");
      state.setMode(params.modeId);
      return {};
    })
    .onRequest("session/set_config_option", ({ params }) => {
      state.record({ method: "session/set_config_option", params });
      if (!state.setOption(params.configId, String(params.value))) {
        throw RequestError.invalidParams(params, "unknown option value");
      }
      return { configOptions: state.configOptions() };
    })
    .onRequest("session/close", async ({ params }) => {
      state.record({ method: "session/close", params });
      await state.answering("session/close");
      if (scenario.closeError === true) throw RequestError.internalError(undefined, "no close");
      return {};
    });
}

/** Adds the turn handlers: prompt, steering extension, cancel. */
function withTurnHandlers(state: FakeAgentState, app: AgentApp): AgentApp {
  return app
    .onRequest("session/prompt", ({ client, params }) => {
      state.record({ method: "session/prompt", params });
      return runPrompt(state, client, params.sessionId);
    })
    .onRequest("_session/steering", raw, async ({ params, requestId }) => {
      state.record({ method: "_session/steering", params });
      await state.answering("_session/steering");
      const { answer, endsTurn } = steeringAnswer(state, params);
      const turn = state.inflight;
      if (endsTurn && turn !== undefined) state.pendingEnd = { id: requestId, turn };
      return answer;
    })
    .onNotification("session/cancel", ({ params }) => {
      state.record({ method: "session/cancel", params });
      state.pendingEnd = undefined;
      state.inflight?.finish({ stopReason: "cancelled" });
    });
}

/** Serves ACP v1 on stdio as the scenario file at `scenarioPath` describes. */
export function runFakeAcpAgent(scenarioPath: string): void {
  const parsed = v.safeParse(
    v.pipe(v.string(), v.parseJson(), scenarioSchema),
    readFileSync(scenarioPath, "utf8"),
  );
  if (!parsed.success) {
    const where = parsed.issues.map((i) => v.getDotPath(i) ?? "scenario").join(", ");
    process.stderr.write(`invalid fake agent scenario at ${where}\n`);
    process.exit(2);
  }
  const scenario = parsed.output;
  const state = new FakeAgentState(scenario);
  state.record({ start: { pid: process.pid, cwd: process.cwd() } });
  watchControl(state);
  const output = new WritableStream<Uint8Array>({
    write(chunk) {
      const ends = state.pendingEnd;
      if (ends === undefined || !answersRequest(new TextDecoder().decode(chunk), ends.id)) {
        process.stdout.write(chunk);
        return;
      }
      state.pendingEnd = undefined;
      // The steering answer is on the wire before the turn ends, so the prompt answer follows it.
      process.stdout.write(chunk, () => {
        if (state.inflight === ends.turn) ends.turn.finish({});
      });
    },
  });
  withTurnHandlers(state, sessionHandlers(state)).connect(ndJsonStream(output, Bun.stdin.stream()));
}

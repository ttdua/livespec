import {
  domainError,
  err,
  idOf,
  type AgentSessionErrorCode,
  type AgentSessionPort,
  type InputDelivery as PortInput,
  type Logger,
  type LogFields,
  type SessionId,
  type SessionState,
  type Span,
  type SpanAttributes,
  type Tracer,
} from "@livespec/contracts";
import {
  InMemoryEventBus,
  ManualClock,
  ScriptedAgentSession,
  SequentialIdGenerator,
  noopLogger,
} from "@livespec/contracts/fakes";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import type { Kysely, KyselyPlugin } from "kysely";
import { createInputDelivery } from "./server/input-delivery.ts";
import { createInputQueue } from "./server/input-queue.ts";
import { createRoutingLog } from "./server/routing-log.ts";
import {
  inputsMigrations,
  sqliteInputsRepositories,
  type InputsRepositories,
  type InputsTables,
} from "./store/index.ts";

export type RecordedSpan = { name: string; attributes: Record<string, string | number | boolean> };
export type RecordedLog = { level: string; msg: string; fields?: LogFields };

export function recordingTracer(): Tracer & { spans: RecordedSpan[]; errors: unknown[] } {
  const spans: RecordedSpan[] = [];
  const errors: unknown[] = [];
  return {
    spans,
    errors,
    span<T>(name: string, fn: (span: Span) => T, attributes?: SpanAttributes): T {
      const rec: RecordedSpan = { name, attributes: { ...attributes } };
      spans.push(rec);
      return fn({
        setAttribute: (k, v) => {
          rec.attributes[k] = v;
        },
        recordError: (e) => {
          errors.push(e);
        },
      });
    },
  };
}

export function recordingLogger(): Logger & { logs: RecordedLog[] } {
  const logs: RecordedLog[] = [];
  const at =
    (level: string) =>
    (msg: string, fields?: LogFields): void => {
      logs.push({ level, msg, ...(fields === undefined ? {} : { fields }) });
    };
  const logger: Logger & { logs: RecordedLog[] } = {
    ...noopLogger,
    logs,
    debug: at("debug"),
    info: at("info"),
    warn: at("warn"),
    error: at("error"),
    child: () => logger,
  };
  return logger;
}

/** Input id the fake records when `openSession` starts a turn to make a session `running`. */
export const primerInputId = (s: SessionId) => idOf("input", `primer-${s}`);

/** Opens `id` on the fake port; `running` starts a turn with a primer Input, `closed` closes it. */
export async function openSession(
  port: ScriptedAgentSession,
  id: string,
  state: SessionState = "idle",
): Promise<SessionId> {
  const sessionId = idOf("session", id);
  const agentId = idOf("agent", "agent-a");
  const created = await port.create({
    sessionId,
    agentId,
    model: { agentId, modelId: "model-1" },
    effort: "medium",
    cwd: "/work",
    role: "implementer",
    tools: [],
    skillPaths: [],
    mcpServers: [],
  });
  if (!created.ok) throw new Error(`cannot open ${id}: ${created.error.code}`);
  if (state === "running") {
    await port.deliver(sessionId, { inputId: primerInputId(sessionId), text: "primer" });
  }
  if (state === "closed") await port.close(sessionId);
  return sessionId;
}

/** A plain object forwarding every port call to `port`; spread it to override single methods. */
export function portMethods(port: AgentSessionPort): AgentSessionPort {
  return withDeliver(port, (id, input) => port.deliver(id, input));
}

/** `port` with `deliver` replaced; every other call is forwarded. */
function withDeliver(
  port: AgentSessionPort,
  deliver: AgentSessionPort["deliver"],
): AgentSessionPort {
  return {
    create: (req) => port.create(req),
    resume: (req) => port.resume(req),
    deliver,
    setEffort: (id, effort) => port.setEffort(id, effort),
    interrupt: (id) => port.interrupt(id),
    close: (id) => port.close(id),
    state: (id) => port.state(id),
    subscribe: (id, listener) => port.subscribe(id, listener),
  };
}

/** Refuses the `failOnCall`-th `deliver` (1-based) with `unavailable`, delivering nothing. */
export function failingPort(port: AgentSessionPort, failOnCall: number): AgentSessionPort {
  let calls = 0;
  return withDeliver(port, async (id: SessionId, input: PortInput) => {
    calls += 1;
    if (calls === failOnCall) {
      return err(domainError<AgentSessionErrorCode>("unavailable", "scripted port failure"));
    }
    return port.deliver(id, input);
  });
}

/** Holds the first `deliver` until `release` is called. */
export function gatedPort(port: AgentSessionPort): { port: AgentSessionPort; release(): void } {
  let release = (): void => undefined;
  const opened = new Promise<void>((resolve) => {
    release = resolve;
  });
  let first = true;
  const gated = withDeliver(port, async (id, input) => {
    if (first) {
      first = false;
      await opened;
    }
    return port.deliver(id, input);
  });
  return { port: gated, release: () => release() };
}

/** Repositories whose `failOnCall`-th `markDelivered` (1-based) throws; other calls work. */
export function failOnceMarkDelivered(
  repos: InputsRepositories,
  failOnCall = 1,
): InputsRepositories {
  let calls = 0;
  return (db) => {
    const bound = repos(db);
    return {
      ...bound,
      inputs: {
        ...bound.inputs,
        markDelivered: async (...args) => {
          calls += 1;
          if (calls === failOnCall) {
            throw new Error("scripted markDelivered failure");
          }
          return bound.inputs.markDelivered(...args);
        },
      },
    };
  };
}

/** Repositories whose `markRead` always throws. */
export function failingMarkRead(repos: InputsRepositories): InputsRepositories {
  return (db) => {
    const bound = repos(db);
    return {
      ...bound,
      inputs: {
        ...bound.inputs,
        markRead: async () => {
          throw new Error("scripted markRead failure");
        },
      },
    };
  };
}

/** Counts every query run through the db it is attached to. */
function queryCounter(): {
  plugin: KyselyPlugin;
  queries: { readonly count: number; reset(): void };
} {
  let count = 0;
  return {
    plugin: {
      transformQuery: (a) => {
        count += 1;
        return a.node;
      },
      transformResult: async (a) => a.result,
    },
    queries: {
      get count() {
        return count;
      },
      reset: () => {
        count = 0;
      },
    },
  };
}

/** A migrated store (unless `db` is given), fakes, recording collaborators and the services. */
export async function setupInputs(
  opts: { repos?: InputsRepositories; db?: Kysely<OutboxTables & InputsTables> } = {},
) {
  const store =
    opts.db === undefined
      ? await createTestStore<OutboxTables & InputsTables>({ modules: [inputsMigrations] })
      : undefined;
  const counter = queryCounter();
  const base = (opts.db ?? store?.db) as Kysely<OutboxTables & InputsTables>;
  const db = base.withPlugin(counter.plugin);
  const repos = opts.repos ?? sqliteInputsRepositories;
  const clock = new ManualClock(new Date("2026-12-08T00:00:00Z"));
  const ids = new SequentialIdGenerator();
  const bus = new InMemoryEventBus();
  const logger = recordingLogger();
  const tracer = recordingTracer();
  const deps = { db, repos, clock, ids, bus, logger, tracer };
  const port = new ScriptedAgentSession();
  return {
    store,
    db,
    queries: counter.queries,
    deps,
    clock,
    ids,
    bus,
    logger,
    tracer,
    port,
    queue: createInputQueue(deps),
    delivery: createInputDelivery({ ...deps, port }),
    routing: createRoutingLog(deps),
    openSession: (id: string, state?: SessionState) => openSession(port, id, state),
    dispose: () => store?.dispose(),
  };
}

export type InputsTestbed = Awaited<ReturnType<typeof setupInputs>>;

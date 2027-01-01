import {
  idOf,
  type ChangeId,
  type LogFields,
  type Logger,
  type Span,
  type SpanAttributes,
  type Tracer,
} from "@livespec/contracts";
import {
  InMemoryEventBus,
  ManualClock,
  SequentialIdGenerator,
  noopLogger,
} from "@livespec/contracts/fakes";
import type { ModuleMigrations, OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import type { KyselyPlugin } from "kysely";
import type { Change, Flow, PackPin } from "../../src/domain/change.ts";
import {
  FakeChangeClosing,
  FakeChangeUnits,
  FakeExitCheck,
  FakeGateStatus,
  FakeIncomingFindings,
  FakeInputSink,
  FakeMainSessions,
  FakePackFlows,
  FakePhaseEntries,
  FakePlanRevisions,
  FakeProjectRules,
  FakeSpecDeltas,
  FakeStatusSignals,
  FakeStuckRequests,
} from "../fakes/ports.ts";
import {
  changesMigrations,
  sqliteChangeRepositories,
  type ChangesTables,
} from "../../src/store/index.ts";
import { createChangesService } from "../../src/server/changes-service.ts";
import type { ChangesServiceDeps } from "../../src/server/deps.ts";
import type { ChangeRepositoryFactory, ProjectRuleValues } from "../../src/server/ports.ts";

export type Db = OutboxTables & ChangesTables;
export type RecordedSpan = { name: string; attributes: Record<string, string | number | boolean> };
export type RecordedLog = { level: string; msg: string; fields?: LogFields };

export const P1 = idOf("project", "p1");
export const P2 = idOf("project", "p2");
export const PIN_V2: PackPin = { packId: "agent-skills", versionId: "v2", number: 2 };

export const AGENT_FLOW: Flow = {
  changeIterations: 3,
  phases: [
    { id: "define", kind: "specify", gate: "human", checks: [] },
    { id: "plan", kind: "plan", gate: "escalating", checks: [] },
    { id: "build", kind: "build", gate: "self", checks: [] },
    { id: "review", kind: "review", gate: "self", checks: [] },
    { id: "ship", kind: "ship", gate: "human", checks: [] },
  ],
};

export const BUILD_RULES: ProjectRuleValues = {
  dependencyBlock: "build",
  planGate: "on-escalation",
};

export function recordingTracer(): Tracer & { spans: RecordedSpan[] } {
  const spans: RecordedSpan[] = [];
  return {
    spans,
    span<T>(name: string, fn: (span: Span) => T, attributes?: SpanAttributes): T {
      const rec: RecordedSpan = { name, attributes: { ...attributes } };
      spans.push(rec);
      return fn({
        setAttribute: (k, v) => {
          rec.attributes[k] = v;
        },
        recordError: () => {},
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

/** Counts every query run through the repositories it builds. */
export function countingRepos(): { repos: ChangeRepositoryFactory; count: () => number } {
  let queries = 0;
  const plugin: KyselyPlugin = {
    transformQuery: (args) => {
      queries += 1;
      return args.node;
    },
    transformResult: async (args) => args.result,
  };
  return {
    repos: (db) => sqliteChangeRepositories(db.withPlugin(plugin)),
    count: () => queries,
  };
}

export type SetupOptions = {
  rules?: ProjectRuleValues;
  repos?: ChangeRepositoryFactory;
  /** Further migrations, e.g. a projection the test attaches. */
  modules?: readonly ModuleMigrations[];
};

/** A migrated store, the service over every fake, and helpers; rules default to `BUILD_RULES`. */
export async function setupChanges(options: SetupOptions = {}) {
  const store = await createTestStore<Db>({
    modules: [changesMigrations, ...(options.modules ?? [])],
  });
  const clock = new ManualClock(new Date("2026-12-20T10:00:00Z"));
  const sessions = new FakeMainSessions();
  const fakes = {
    flows: new FakePackFlows(),
    projects: new FakeProjectRules(),
    deltas: new FakeSpecDeltas(),
    gates: new FakeGateStatus(),
    plans: new FakePlanRevisions(),
    exitCheck: new FakeExitCheck(),
    signals: new FakeStatusSignals(),
    sessions,
    inputs: new FakeInputSink(sessions),
    incoming: new FakeIncomingFindings(),
    phaseEntries: new FakePhaseEntries(),
    stuck: new FakeStuckRequests(),
    closing: new FakeChangeClosing(),
  };
  fakes.flows.setPin(P1, PIN_V2);
  fakes.flows.setFlow(PIN_V2.versionId, AGENT_FLOW);
  fakes.projects.set(P1, options.rules ?? BUILD_RULES);
  fakes.projects.set(P2, options.rules ?? BUILD_RULES);
  const bus = new InMemoryEventBus();
  const tracer = recordingTracer();
  const logger = recordingLogger();
  const deps: ChangesServiceDeps = {
    db: store.db,
    repos: options.repos ?? sqliteChangeRepositories,
    flows: fakes.flows,
    projects: fakes.projects,
    deltas: fakes.deltas,
    gates: fakes.gates,
    plans: fakes.plans,
    exitChecks: [fakes.exitCheck],
    signals: [fakes.signals],
    sessions: fakes.sessions,
    inputs: fakes.inputs,
    incoming: fakes.incoming,
    phaseEntries: fakes.phaseEntries,
    units: new FakeChangeUnits(store.db, clock, fakes),
    stuck: fakes.stuck,
    clock,
    ids: new SequentialIdGenerator(),
    bus,
    logger,
    tracer,
  };
  const service = createChangesService(deps);
  return {
    store,
    deps,
    service,
    clock,
    bus,
    tracer,
    logger,
    ...fakes,
    repo: () => (options.repos ?? sqliteChangeRepositories)(store.db),
    eventTypes: () => bus.published.map((e) => e.type),
    dispose: () => store.dispose(),
  };
}

export type Harness = Awaited<ReturnType<typeof setupChanges>>;

type Res<T> = { ok: true; value: T } | { ok: false; error: { code: string } };

export function must<T>(r: Res<T>): T {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
}

/** The value, or a failure naming what was missing (replaces `!` in tests). */
export function present<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`expected ${what} to be present`);
  return value;
}

/** The listed row of a change in project `P1`. */
export async function rowOf(h: Harness, id: ChangeId) {
  return present(
    (await h.service.listChanges(P1)).find((r) => r.id === id),
    `the row of change ${id}`,
  );
}

export function codeOf(r: Res<unknown>): string {
  if (r.ok) throw new Error("expected a refusal");
  return r.error.code;
}

export const newChange = (base: string, over: Record<string, unknown> = {}) => ({
  projectId: P1,
  base,
  context: { summary: `Summary of ${base}`, references: ["docs/a.md"] },
  ...over,
});

export async function create(h: Harness, base: string, over: Record<string, unknown> = {}) {
  return must(await h.service.create(newChange(base, over), "user"));
}

/** Creates and starts a change (in `define`, iteration 1, session opened). */
export async function started(h: Harness, base: string, over: Record<string, unknown> = {}) {
  const change = await create(h, base, over);
  return must(await h.service.start(change.id, "user"));
}

const stateOf = (change: Change) => {
  if (change.state.stage !== "started") throw new Error(`${change.id} is not started`);
  return change.state;
};

/** Approves the current gate and moves forward until the change is in `phaseId`. */
export async function moveTo(h: Harness, id: ChangeId, phaseId: string): Promise<Change> {
  let change = must(await h.service.get(id));
  while (stateOf(change).phase.phaseId !== phaseId) {
    const { phase } = stateOf(change);
    h.gates.approve(id, phase.phaseId, phase.iteration);
    change = must(await h.service.nextPhase(id, "agent"));
  }
  return change;
}

export const phaseOf = (change: Change) => stateOf(change).phase;

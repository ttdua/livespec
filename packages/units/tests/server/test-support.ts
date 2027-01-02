import {
  idOf,
  type ChangeId,
  type CommitInfo,
  type DomainEvent,
  type RequestId,
  type UnitId,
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
import { createEffectDispatcher, type ModuleMigrations } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import type { ChangeInfo } from "../../src/domain/facts.ts";
import {
  FakeBaseRunReports,
  FakeBuildModeAdvisor,
  FakeChangeFacts,
  FakeChangeSpec,
  FakePlanGates,
  FakePlanLimits,
  FakeRequestAnswers,
  FakeUnitRequests,
  FakeUnitReviews,
  FakeUnitWorkspace,
  FakeVerifyRuns,
} from "../fakes/ports.ts";
import { sqliteUnitRepositories, unitsMigrations } from "../../src/store/index.ts";
import { CHANGE, changeInfo, knownSpec, PROJECT, rawUnit, verifyRun } from "../testing/builders.ts";
import type { UnitsDb, UnitsServiceDeps } from "../../src/server/deps.ts";
import { sha256Digest } from "../../src/server/digest.ts";
import type { ChangeFacts, UnitRepositoryFactory } from "../../src/server/ports.ts";
import { unitEffectHandlers } from "../../src/server/resume-answers.ts";
import { createUnitsService } from "../../src/server/units-service.ts";

export type RecordedSpan = { name: string; attributes: Record<string, string | number | boolean> };
export type RecordedLog = { level: string; msg: string; fields?: LogFields };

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

export type SetupOptions = {
  repos?: UnitRepositoryFactory;
  /** Replaces the `ChangeFacts` fake; gets the store to read through the outer `db`. */
  changes?: (db: UnitsServiceDeps["db"]) => ChangeFacts;
  /** Migration sets besides `units` (for example `references`). */
  modules?: readonly ModuleMigrations[];
};

/** A migrated SQLite store, the service over every fake (change `CHANGE` in `plan`), and helpers. */
export async function setupUnits(options: SetupOptions = {}) {
  const store = await createTestStore<UnitsDb>({
    modules: [...(options.modules ?? []), unitsMigrations],
  });
  const clock = new ManualClock(new Date("2026-12-25T10:00:00Z"));
  const fakes = {
    changeFacts: new FakeChangeFacts(),
    spec: new FakeChangeSpec(),
    limits: new FakePlanLimits(),
    gates: new FakePlanGates(),
    workspace: new FakeUnitWorkspace(),
    verify: new FakeVerifyRuns(),
    advisor: new FakeBuildModeAdvisor(),
    requests: new FakeUnitRequests(store.db, clock),
    reviews: new FakeUnitReviews(),
    answers: new FakeRequestAnswers(),
    reports: new FakeBaseRunReports(),
  };
  fakes.changeFacts.set(CHANGE, changeInfo());
  fakes.spec.set(CHANGE, { hasDelta: false, known: knownSpec(), delta: [], capabilities: 0 });
  const bus = new InMemoryEventBus();
  const tracer = recordingTracer();
  const logger = recordingLogger();
  const deps: UnitsServiceDeps = {
    db: store.db,
    repos: options.repos ?? sqliteUnitRepositories,
    ...fakes,
    changes: options.changes?.(store.db) ?? fakes.changeFacts,
    digest: sha256Digest,
    clock,
    ids: new SequentialIdGenerator(),
    bus,
    logger,
    tracer,
  };
  const setPhase = (kind: "specify" | "plan" | "build" | "review", changeId: ChangeId = CHANGE) =>
    fakes.changeFacts.set(
      changeId,
      changeInfo({
        phase: { id: kind, kind, iteration: 1, checks: [] },
        pastPlan: !["specify", "plan"].includes(kind),
      }),
    );
  const dispatcher = createEffectDispatcher({
    db: store.db,
    handlers: unitEffectHandlers(deps),
    clock,
    onFailed: () => {},
    onError: (error) => {
      throw error;
    },
  });
  return {
    store,
    deps,
    /** Runs every due effect; returns the number of attempts. */
    runEffects: () => dispatcher.runDue(),
    effects: () =>
      store.db
        .selectFrom("store_effects")
        .select(["kind", "state", "consecutive_failures"])
        .orderBy("id")
        .execute(),
    service: createUnitsService(deps),
    clock,
    bus,
    tracer,
    logger,
    ...fakes,
    setPhase,
    setChange: (info: ChangeInfo, changeId: ChangeId = CHANGE) =>
      fakes.changeFacts.set(changeId, info),
    repo: () => sqliteUnitRepositories(store.db),
    unitsChanged: () =>
      bus.published.flatMap((e) => (e.type === "units.changed" ? [e.payload.version] : [])),
    dispose: () => store.dispose(),
  };
}

export type Harness = Awaited<ReturnType<typeof setupUnits>>;

/** A raw plan of the named units, each with a distinct Verify command. */
export const rawPlan = (...names: string[]) =>
  names.map((name) => rawUnit(name, { verify: `bun test ${name}.test.ts` }));

export const SESSION = idOf("session", "s1");

type Res<T> = { ok: true; value: T } | { ok: false; error: { code: string } };

export function must<T>(r: Res<T>): T {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
}

/** A commit on unit `unit` of change `add-login` carrying its trailer. */
export const trailered = (sha: string, unit: string): CommitInfo => ({
  sha,
  message: "m",
  trailers: [{ key: "Livespec-Unit", value: `add-login/${unit}` }],
  parents: ["p"],
});

/** Plans and locks the named units in `build`; returns their ids in plan order. */
export async function planInBuild(h: Harness, ...names: string[]): Promise<UnitId[]> {
  const { view } = must(await h.service.writePlan(CHANGE, rawPlan(...names), { actor: "agent" }));
  h.setPhase("build");
  await h.service.lock(CHANGE);
  return view.units.map((u) => u.id);
}

let heads = 0;

/** One round of `unit`: a start red at a fresh head, one trailered commit, a finish `outcome`. */
export async function round(
  h: Harness,
  id: UnitId,
  unit: string,
  outcome: "red" | "green",
): Promise<void> {
  const target = { kind: "unit" as const, unit };
  const start = `h${(heads += 1)}`;
  h.workspace.setHead(CHANGE, unit, start);
  h.verify.script(target, verifyRun("red"));
  const started = await h.service.start(id, {});
  if (!started.ok && started.error.code !== "unit-running") must(started);
  const head = `h${(heads += 1)}`;
  h.workspace.setHead(CHANGE, unit, head);
  h.workspace.setCommits(CHANGE, unit, [trailered(head, unit)]);
  h.verify.script(target, verifyRun(outcome));
  must(await h.service.finish(id, {}));
}

/** Plans the named units in `build` and fails each until it is stuck; returns their ids. */
export async function stuckUnits(h: Harness, ...names: string[]): Promise<UnitId[]> {
  const ids = await planInBuild(h, ...names);
  for (const [index, id] of ids.entries()) {
    for (let n = 0; n < 5; n++) await round(h, id, names[index]!, "red");
  }
  const stuck = (await h.service.listUnits(CHANGE)).units.filter((u) => u.status === "stuck");
  if (stuck.length !== ids.length) throw new Error(`only ${stuck.length} units are stuck`);
  return ids;
}

let events = 0;

export const answered = (requestId: RequestId, optionId: string): DomainEvent => ({
  id: idOf("event", `answer-${(events += 1)}`),
  type: "request.answered",
  occurredAt: new Date(0),
  projectId: PROJECT,
  payload: { requestId, optionId },
});

export const reviewsChanged = (): DomainEvent => ({
  id: idOf("event", `reviews-${(events += 1)}`),
  type: "reviews.changed",
  occurredAt: new Date(0),
  projectId: PROJECT,
  payload: { changeId: CHANGE, version: 1 },
});

export const withdrawn = (requestId: RequestId): DomainEvent => ({
  id: idOf("event", `withdraw-${(events += 1)}`),
  type: "request.withdrawn",
  occurredAt: new Date(0),
  projectId: PROJECT,
  payload: { requestId },
});

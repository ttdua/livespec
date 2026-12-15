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
import { createTestStore } from "@livespec/store/testing";
import type { ChangeInfo } from "../domain/facts.ts";
import {
  FakeBuildModeAdvisor,
  FakeChangeFacts,
  FakeChangeSpec,
  FakePlanGates,
  FakePlanLimits,
  FakeUnitRequests,
  FakeUnitReviews,
  FakeUnitWorkspace,
  FakeVerifyRuns,
} from "../fakes/ports.ts";
import { sqliteUnitRepositories, unitsMigrations } from "../store/index.ts";
import { CHANGE, changeInfo, knownSpec, rawUnit } from "../testing/builders.ts";
import type { UnitsDb, UnitsServiceDeps } from "./deps.ts";
import { sha256Digest } from "./digest.ts";
import type { ChangeFacts, UnitRepositoryFactory } from "./ports.ts";
import { createUnitsService } from "./units-service.ts";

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
};

/** A migrated SQLite store, the service over every fake (change `CHANGE` in `plan`), and helpers. */
export async function setupUnits(options: SetupOptions = {}) {
  const store = await createTestStore<UnitsDb>({ modules: [unitsMigrations] });
  const fakes = {
    changeFacts: new FakeChangeFacts(),
    spec: new FakeChangeSpec(),
    limits: new FakePlanLimits(),
    gates: new FakePlanGates(),
    workspace: new FakeUnitWorkspace(),
    verify: new FakeVerifyRuns(),
    advisor: new FakeBuildModeAdvisor(),
    requests: new FakeUnitRequests(),
    reviews: new FakeUnitReviews(),
  };
  fakes.changeFacts.set(CHANGE, changeInfo());
  fakes.spec.set(CHANGE, { hasDelta: false, known: knownSpec(), delta: [], capabilities: 0 });
  const clock = new ManualClock(new Date("2026-12-25T10:00:00Z"));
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
        phase: { id: kind, kind, iteration: 1 },
        pastPlan: !["specify", "plan"].includes(kind),
      }),
    );
  return {
    store,
    deps,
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

import {
  idOf,
  type LogFields,
  type Logger,
  type ProjectId,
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
import type { Kysely, KyselyPlugin, PluginTransformQueryArgs, RootOperationNode } from "kysely";
import {
  FakeChangeCreator,
  FakePackPins,
  FakeShapingForge,
  FakeShapingLimit,
  FakeShapingReviews,
  FakeShapingSignals,
  shapingFakesMigrations,
  type FakeDb,
} from "../fakes/index.ts";
import { shapingsMigrations, sqliteShapingRepositories } from "../store/index.ts";
import type { ShapingRepositoryFactory } from "./ports.ts";
import type { ShapingsServiceDeps } from "./deps.ts";
import { createShapingsService } from "./shapings-service.ts";

export const P1 = idOf("project", "p1");
export const P2 = idOf("project", "p2");
export const PIN = { packId: "agent-skills", versionId: "v2", number: 2 } as const;

export type RecordedSpan = { name: string; attributes: Record<string, string | number | boolean> };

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

/** Throws on an insert or update of `table`: the unit fails after its earlier writes. */
export const failOn = (table: string): KyselyPlugin => ({
  transformQuery(args: PluginTransformQueryArgs): RootOperationNode {
    const node = args.node;
    if (
      (node.kind === "InsertQueryNode" || node.kind === "UpdateQueryNode") &&
      JSON.stringify(node).includes(`"${table}"`)
    ) {
      throw new Error(`injected failure on ${table}`);
    }
    return node;
  },
  transformResult: async (args) => args.result,
});

/** Counts every query run through the repositories it builds. */
export function countingRepos(): { repos: ShapingRepositoryFactory; count: () => number } {
  let queries = 0;
  const plugin: KyselyPlugin = {
    transformQuery: (args) => {
      queries += 1;
      return args.node;
    },
    transformResult: async (args) => args.result,
  };
  return {
    repos: (db) => sqliteShapingRepositories(db.withPlugin(plugin)),
    count: () => queries,
  };
}

export type RecordedLog = { level: string; msg: string; fields?: LogFields };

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
  limit?: number;
  repos?: ShapingRepositoryFactory;
  /** Wraps the service's database (e.g. `failOn`); the store stays plain. */
  wrap?: (db: Kysely<FakeDb>) => Kysely<FakeDb>;
};

/** A migrated store with the fake tables, every port fake and the service over them. */
export async function setupShapings(options: SetupOptions = {}) {
  const store = await createTestStore<FakeDb>({
    modules: [shapingsMigrations, shapingFakesMigrations],
  });
  const clock = new ManualClock(new Date("2026-12-20T10:00:00Z"));
  const ids = new SequentialIdGenerator();
  const bus = new InMemoryEventBus();
  const tracer = recordingTracer();
  const logger = recordingLogger();
  const pins = new FakePackPins();
  pins.set(P1, PIN);
  pins.set(P2, PIN);
  const limit = new FakeShapingLimit();
  limit.set(options.limit ?? 5);
  const reviews = new FakeShapingReviews();
  const signals = new FakeShapingSignals();
  const changes = new FakeChangeCreator(ids, clock);
  const forge = new FakeShapingForge();
  const deps: ShapingsServiceDeps<FakeDb> = {
    db: options.wrap === undefined ? store.db : options.wrap(store.db),
    dbOf: (x) => x,
    repos: options.repos ?? sqliteShapingRepositories,
    pins,
    limit,
    unitOf: (x) => x,
    reviews,
    signals,
    changes,
    clock,
    ids,
    bus,
    logger,
    tracer,
  };
  const service = createShapingsService(deps);
  return {
    store,
    deps,
    service,
    clock,
    bus,
    tracer,
    logger,
    pins,
    limit,
    reviews,
    signals,
    changes,
    forge,
    repo: () => (options.repos ?? sqliteShapingRepositories)(store.db),
    eventTypes: (since = 0): string[] => bus.published.slice(since).map((e) => e.type),
    effects: () => store.db.selectFrom("store_effects").selectAll().orderBy("id").execute(),
    dispose: () => store.dispose(),
  };
}

export type Harness = Awaited<ReturnType<typeof setupShapings>>;

export type Res<T> = { ok: true; value: T } | { ok: false; error: { code: string } };

export function must<T>(r: Res<T>): T {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
}

export function codeOf(r: Res<unknown>): string {
  if (r.ok) throw new Error("expected a refusal");
  return r.error.code;
}

export function present<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`expected ${what} to be present`);
  return value;
}

export const issue = (number: number, version = "v1") => ({
  kind: "issue",
  number,
  version,
  title: `Issue ${number}`,
});

export const newShaping = (over: Record<string, unknown> = {}) => ({
  projectId: P1,
  title: "Rate limits",
  sources: [issue(12)],
  ...over,
});

export async function open(h: Harness, over: Record<string, unknown> = {}) {
  return must(await h.service.open(newShaping(over), "agent"));
}

export const proposed = (base: string, over: Record<string, unknown> = {}) => ({
  base,
  intent: `Intent of ${base}`,
  scope: "api",
  outOfScope: "ui",
  covers: [],
  ...over,
});

export const brief = (over: Record<string, unknown> = {}) => ({
  decisions: ["keep the default at 100"],
  changes: [proposed("rate-limit", { covers: [12] })],
  ...over,
});

/** Opens a Shaping and submits `b` (default: one change covering #12): in review. */
export async function inReview(
  h: Harness,
  b: Record<string, unknown> = brief(),
  over: Record<string, unknown> = {},
) {
  const s = await open(h, over);
  return must(await h.service.submitBrief(s.id, b, "agent"));
}

export type { ProjectId };

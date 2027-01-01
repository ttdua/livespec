import {
  err,
  idOf,
  isRecord,
  type DomainEvent,
  type IdGenerator,
  type LogFields,
  type Logger,
  type ProjectId,
  type RequestId,
  type ShapingId,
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
import { publishAfterCommit } from "@livespec/contracts/app";
import { transact, type ModuleMigrations, type UnitOfWork } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import type { Kysely, KyselyPlugin } from "kysely";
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
import type { Shaping } from "../../src/domain/shaping.ts";
import {
  approveInUnit,
  requestChangesInUnit,
  type ReviewDecisionRequest,
} from "../../src/review/index.ts";
import type { ApprovalInput } from "../../src/server/approve.ts";
import {
  shapingsMigrations,
  sqliteShapingRepositories,
  type ShapingsDb,
} from "../../src/store/index.ts";
import type { ShapingRepositoryFactory } from "../../src/server/ports.ts";
import { readRepo, type ShapingsServiceDeps } from "../../src/server/deps.ts";
import type { ShapingError, ShapingResult } from "../../src/server/run-command.ts";
import { createShapingsService } from "../../src/server/shapings-service.ts";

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
  ids?: IdGenerator;
  repos?: ShapingRepositoryFactory;
  /** Migrations of other modules, run on the same store. */
  modules?: readonly ModuleMigrations[];
  /** Wraps the service's database (e.g. `failOn`); the store stays plain. */
  wrap?: (db: Kysely<FakeDb>) => Kysely<FakeDb>;
};

/** A migrated store with the fake tables, every port fake and the service over them. */
export async function setupShapings(options: SetupOptions = {}) {
  const store = await createTestStore<FakeDb>({
    modules: [shapingsMigrations, shapingFakesMigrations, ...(options.modules ?? [])],
  });
  const clock = new ManualClock(new Date("2026-12-20T10:00:00Z"));
  const ids = options.ids ?? new SequentialIdGenerator();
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

/** Every stored row and the number of published events, to compare before and after. */
export const stateOf = async (hh: Harness) => ({
  shapings: await hh.repo().byProject(P1),
  other: await hh.repo().byProject(P2),
  version: [await hh.repo().version(P1), await hh.repo().version(P2)],
  steps: await hh.store.db.selectFrom("shaping_step").selectAll().execute(),
  findings: await hh.store.db.selectFrom("shaping_finding").selectAll().execute(),
  related: await hh.store.db.selectFrom("shaping_related_issue").selectAll().execute(),
  sources: await hh.store.db.selectFrom("shaping_source").selectAll().execute(),
  changeIssues: await hh.store.db.selectFrom("shaping_change_issue").selectAll().execute(),
  effects: await hh.effects(),
  changes: await hh.changes.changes(hh.store.db),
  notes: await hh.changes.notes(hh.store.db),
  reviews: await hh.reviews.opened(hh.store.db),
  events: hh.bus.published.length,
});

class Refused extends Error {
  constructor(readonly error: ShapingError) {
    super(error.code);
  }
}

/** Decides as the caller of the `review` entry does: rolls back on a refusal, publishes after commit. */
async function decideReview<DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
  id: ShapingId,
  requestId: RequestId | undefined,
  decide: (
    unit: UnitOfWork<DB, DomainEvent>,
    req: ReviewDecisionRequest,
  ) => Promise<ShapingResult<Shaping>>,
): Promise<ShapingResult<Shaping>> {
  const limit = await deps.limit.max();
  const state = (await readRepo(deps).get(id))?.state;
  const stored = state?.stage === "active" ? state.review?.requestId : undefined;
  const req = {
    shapingId: id,
    requestId: requestId ?? stored ?? idOf("request", "no-review"),
    limit,
  };
  try {
    const { value, events } = await transact(
      deps.db,
      deps.clock,
      async (unit: UnitOfWork<DB, DomainEvent>) => {
        const result = await decide(unit, req);
        if (!result.ok) throw new Refused(result.error);
        return result;
      },
    );
    await publishAfterCommit(deps.bus, events, deps.logger);
    return value;
  } catch (error) {
    if (error instanceof Refused) return err(error.error);
    throw error;
  }
}

/** The brief's own values, each change shown under `names.get(base)` or its base name. */
async function ownProposal<DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
  id: ShapingId,
  names: ReadonlyMap<string, string> = new Map(),
) {
  const changes = (await readRepo(deps).get(id))?.brief?.changes;
  return changes?.map(({ base, priority, dependsOn }) => ({
    base,
    priority,
    dependsOn,
    name: names.get(base) ?? base,
  }));
}

/** The names a `names-changed` refusal says the changes would get, by the name shown. */
function actualNames(result: ShapingResult<Shaping>): ReadonlyMap<string, string> | undefined {
  if (result.ok || result.error.code !== "names-changed") return undefined;
  const names = result.error.details?.names;
  if (!Array.isArray(names)) return undefined;
  return new Map(
    names.flatMap((entry: unknown): [string, string][] =>
      isRecord(entry) && typeof entry.shown === "string" && typeof entry.actual === "string"
        ? [[entry.shown, entry.actual]]
        : [],
    ),
  );
}

/**
 * Approves under the stored review request, or under `requestId` when given. Without a proposal
 * in `words` it sends the brief's own values, shown under the names the changes would get.
 */
export async function approveReview<DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
  id: ShapingId,
  requestId?: RequestId,
  words: Partial<ApprovalInput> = {},
) {
  const approve = (proposal: unknown) =>
    decideReview(deps, id, requestId, (unit, req) =>
      approveInUnit(deps, unit, { notes: "", comments: [], ...words, ...req, proposal }),
    );
  if ("proposal" in words) return approve(words.proposal);
  const first = await approve(await ownProposal(deps, id));
  const names = actualNames(first);
  return names === undefined ? first : approve(await ownProposal(deps, id, names));
}

/** Requests changes under the stored review request, or under `requestId` when given. */
export const requestReviewChanges = <DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
  id: ShapingId,
  note: string,
  requestId?: RequestId,
) =>
  decideReview(deps, id, requestId, (unit, req) =>
    requestChangesInUnit(deps, unit, { ...req, note }),
  );

export type { ProjectId };

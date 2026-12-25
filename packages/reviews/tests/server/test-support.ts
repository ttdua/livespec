import {
  idOf,
  type ChangeId,
  type RequestId,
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
import type { ChangeFact } from "../../src/domain/change-fact.ts";
import type { ReviewSubject } from "../../src/domain/round.ts";
import {
  FakeChangeFacts,
  FakeChangeHeads,
  FakeFindingDecisions,
  FakeFixEvidence,
  FakeFollowUpWork,
  FakeHandoffInputs,
  FakeReviewLimits,
  FakeReviewRequests,
  FakeShapingFacts,
  FakeUnitFiles,
} from "../fakes/ports.ts";
import { reviewsMigrations, sqliteReviewRepositories } from "../../src/store/index.ts";
import { CHANGE, PROJECT, SESSION } from "../testing/builders.ts";
import type { ReviewsDb, ReviewsServiceDeps } from "../../src/server/deps.ts";
import { reviewEffectHandlers } from "../../src/server/effect-handlers.ts";
import { createReviewsService } from "../../src/server/reviews-service.ts";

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

/** A started change in `review` iteration 1 of project `PROJECT`. */
export const changeFact = (patch: Partial<ChangeFact> = {}): ChangeFact => ({
  id: CHANGE,
  projectId: PROJECT,
  name: "add-login",
  stage: "started",
  phase: { id: "review", kind: "review", iteration: 1, checks: [] },
  status: "active",
  priority: "normal",
  ...patch,
});

/** A migrated store and the service over every fake; change `CHANGE` is started in `review`. */
export async function setupReviews(options: { modules?: readonly ModuleMigrations[] } = {}) {
  const store = await createTestStore<ReviewsDb>({
    modules: [reviewsMigrations, ...(options.modules ?? [])],
  });
  const clock = new ManualClock(new Date("2026-12-25T10:00:00Z"));
  const decisions = new FakeFindingDecisions();
  const fakes = {
    changes: new FakeChangeFacts(),
    heads: new FakeChangeHeads(),
    unitFiles: new FakeUnitFiles(),
    fixEvidence: new FakeFixEvidence(),
    limits: new FakeReviewLimits(),
    reviewRequests: new FakeReviewRequests(store.db, clock, decisions),
    decisions,
    followUp: new FakeFollowUpWork(),
    shapings: new FakeShapingFacts(),
    handoff: new FakeHandoffInputs(),
  };
  fakes.changes.set(changeFact());
  fakes.heads.setHead(CHANGE, "abc1");
  const bus = new InMemoryEventBus();
  const tracer = recordingTracer();
  const logger = recordingLogger();
  const deps: ReviewsServiceDeps = {
    db: store.db,
    repos: sqliteReviewRepositories,
    ...fakes,
    clock,
    ids: new SequentialIdGenerator(),
    bus,
    logger,
    tracer,
  };
  const service = createReviewsService(deps);
  const open = (patch: Record<string, unknown> = {}) =>
    service.openRound({
      changeId: CHANGE,
      subject: { kind: "change" } satisfies ReviewSubject,
      reviewerSession: SESSION,
      ...patch,
    });
  const handlers = reviewEffectHandlers(deps);
  const dispatcher = createEffectDispatcher({
    db: store.db,
    handlers,
    clock,
    onFailed: () => {},
    onError: (error) => {
      throw error;
    },
  });
  /** Publishes one request event; fails the test when a subscriber throws. */
  const publishRequest = async (
    type: "request.answered" | "request.withdrawn",
    requestId: RequestId,
  ) => {
    const base = { id: deps.ids.next("event"), occurredAt: clock.now(), projectId: PROJECT };
    const report = await bus.publish([
      type === "request.answered"
        ? { ...base, type, payload: { requestId, optionId: "x" } }
        : { ...base, type, payload: { requestId } },
    ]);
    if (report.failures.length > 0) throw report.failures[0]?.error;
  };
  return {
    store,
    deps,
    dispatcher,
    handlers,
    publishRequest,
    effects: () => store.db.selectFrom("store_effects").selectAll().orderBy("id").execute(),
    service,
    clock,
    bus,
    tracer,
    logger,
    ...fakes,
    open,
    repo: () => sqliteReviewRepositories(store.db),
    published: (type: string) => bus.published.filter((e) => e.type === type),
    versions: (changeId: ChangeId = CHANGE) =>
      bus.published.flatMap((e) =>
        e.type === "reviews.changed" && e.payload.changeId === changeId ? [e.payload.version] : [],
      ),
    dispose: () => store.dispose(),
  };
}

export type Harness = Awaited<ReturnType<typeof setupReviews>>;

type Res<T> = { ok: true; value: T } | { ok: false; error: { code: string } };

export function must<T>(r: Res<T>): T {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
}

/** A valid finding item at `path`. */
export const findingItem = (patch: Record<string, unknown> = {}) => ({
  severity: "major",
  category: "defect",
  title: "Missing guard",
  location: { kind: "file", path: "src/a.ts", line: 3 },
  evidence: "it breaks",
  fix: "add the guard",
  ...patch,
});

export const OTHER_PROJECT = idOf("project", "prj-2");

/** A valid `requestFindingDecision` input. */
export const decisionInput = (patch: Record<string, unknown> = {}) => ({
  reason: "outside the rate-limit scope",
  changeName: "limit-later",
  shapingTitle: "Limit later",
  consequences: {
    "fix-here": "reopens a unit",
    "new-change": "creates a change",
    shaping: "opens a Shaping",
    skip: "leaves the finding unfixed",
  },
  recommended: "new-change",
  ...patch,
});

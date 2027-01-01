import {
  idOf,
  type LogFields,
  type Logger,
  type RequestId,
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
import { createEffectDispatcher, transact, type OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { SelectQueryNode, TableNode, type KyselyPlugin } from "kysely";
import { decideAnswer } from "../../src/domain/answer.ts";
import { decideWithdraw } from "../../src/domain/rounds.ts";
import type { Request } from "../../src/domain/request.ts";
import {
  FakeAnswerUnits,
  FakeAskerSessions,
  FakeDefineGateConditions,
  FakeEvidenceResolver,
  FakeMainSessionOf,
  FakePlanApprovals,
  FakeReviewFindings,
  FakeReviewedShapings,
  RecordingAnswerDrafts,
  RecordingRequestInputs,
} from "../fakes/ports.ts";
import {
  requestsMigrations,
  sqliteRequestRepositories,
  type RequestsTables,
} from "../../src/store/index.ts";
import type { RequestUnit, UserAnswersDeps } from "../../src/server/deps.ts";
import { openInUnit, raiseIterationStuckInUnit } from "../../src/server/in-unit.ts";
import { validateNewRequest } from "../../src/validate/validate-request.ts";
import { INPUT_EFFECT, requestEffectHandlers } from "../../src/server/input-effect.ts";
import type { RequestRepositoryFactory } from "../../src/server/ports.ts";
import { createRequestsService, type IterationStuck } from "../../src/server/requests-service.ts";

export type Db = OutboxTables & RequestsTables;
export type RecordedSpan = { name: string; attributes: Record<string, string | number | boolean> };
export type RecordedLog = { level: string; msg: string; fields?: LogFields };

export const P1 = idOf("project", "p1");
export const C1 = idOf("change", "c1");
export const C2 = idOf("change", "c2");
export const U3 = idOf("unit", "U3");
export const S1 = idOf("session", "s1");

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

/** Counts the selects on the `request` table run through the repositories it builds. */
export function countingRepos(): { repos: RequestRepositoryFactory; requestReads: () => number } {
  let reads = 0;
  const plugin: KyselyPlugin = {
    transformQuery: (args) => {
      const node = args.node;
      if (SelectQueryNode.is(node)) {
        const from = node.from?.froms[0];
        if (from !== undefined && TableNode.is(from) && from.table.identifier.name === "request") {
          reads += 1;
        }
      }
      return node;
    },
    transformResult: async (args) => args.result,
  };
  return {
    repos: (db) => sqliteRequestRepositories(db.withPlugin(plugin)),
    requestReads: () => reads,
  };
}

/** A migrated store, the service over every fake, and helpers. */
export async function setupRequests(options: { repos?: RequestRepositoryFactory } = {}) {
  const store = await createTestStore<Db>({ modules: [requestsMigrations] });
  const clock = new ManualClock(new Date("2026-12-21T10:00:00Z"));
  const fakes = {
    evidence: new FakeEvidenceResolver(),
    findings: new FakeReviewFindings(),
    conditions: new FakeDefineGateConditions(),
    plans: new FakePlanApprovals(),
    inputs: new RecordingRequestInputs(),
    askers: new FakeAskerSessions(),
    mainSessions: new FakeMainSessionOf(),
    drafts: new RecordingAnswerDrafts(),
    reviewedShapings: new FakeReviewedShapings(store.db, clock),
  };
  const bus = new InMemoryEventBus();
  const tracer = recordingTracer();
  const logger = recordingLogger();
  const repos = options.repos ?? sqliteRequestRepositories;
  const answerUnits = new FakeAnswerUnits(store.db, clock, fakes);
  const deps: UserAnswersDeps = {
    db: store.db,
    repos,
    ...fakes,
    answerUnits,
    clock,
    ids: new SequentialIdGenerator(),
    bus,
    logger,
    tracer,
  };
  const dispatcher = createEffectDispatcher({
    db: store.db,
    handlers: requestEffectHandlers(deps),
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
    runInputs: () => dispatcher.runDue(),
    inputEffects: () =>
      store.db
        .selectFrom("store_effects")
        .selectAll()
        .where("kind", "=", INPUT_EFFECT)
        .orderBy("id")
        .execute(),
    service: createRequestsService(deps),
    clock,
    bus,
    tracer,
    logger,
    ...fakes,
    answerUnits,
    repo: () => sqliteRequestRepositories(store.db),
    eventTypes: () => bus.published.map((e) => e.type),
    dispose: () => store.dispose(),
  };
}

export type Harness = Awaited<ReturnType<typeof setupRequests>>;

type Res<T> = { ok: true; value: T } | { ok: false; error: { code: string } };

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

export const doc = (id = "d1", version = 1) => ({ kind: "document", id, version }) as const;

/** Raw input of `open`: a blocking question about `C1` in `define` iteration 1. */
export function question(
  over: Record<string, unknown> = {},
  content: Record<string, unknown> = {},
) {
  return {
    projectId: P1,
    kind: "question",
    subject: { kind: "change", changeId: C1 },
    origin: { phaseId: "define", phaseKind: "specify", iteration: 1 },
    asker: S1,
    content: {
      ask: "Which address?",
      whyNow: "Blocks the build",
      evidence: [doc()],
      options: [
        { id: "a", label: "Socket", consequence: "uses socket", recommended: true },
        { id: "b", label: "Port", consequence: "uses port" },
      ],
      ifNotAnswered: { blocking: true, onLater: "waits" },
      ...content,
    },
    ...over,
  };
}

const GATE_ORIGINS = {
  "define-gate": { phaseId: "define", phaseKind: "specify" },
  "plan-gate": { phaseId: "plan", phaseKind: "plan" },
  "ship-gate": { phaseId: "ship", phaseKind: "ship" },
} as const;

/** Raw input of a gate of `C1` at `iteration`. */
export function gate(
  kind: keyof typeof GATE_ORIGINS,
  iteration = 1,
  over: Record<string, unknown> = {},
) {
  return question(
    { kind, origin: { ...GATE_ORIGINS[kind], iteration }, ...over },
    { options: [], ask: `${kind} of c1` },
  );
}

/**
 * Raw input of the review of Shaping `s-1`, with no asker. A second review in one test overrides
 * the key, the subject and the evidence.
 */
export function shapingReview(
  over: Record<string, unknown> = {},
  content: Record<string, unknown> = {},
) {
  return {
    projectId: P1,
    kind: "shaping-review",
    subject: { kind: "shaping", shapingId: "s-1" },
    content: {
      ask: "Review the shaping",
      whyNow: "The brief is submitted",
      evidence: [{ kind: "shaping", id: "s-1", version: 1 }],
      ifNotAnswered: { blocking: true, onLater: "The shaping waits" },
      ...content,
    },
    key: "shaping:s-1:review:1",
    ...over,
  };
}

/** Stores `shapingReview(over, content)` as its Shaping does, inside a unit, and publishes. */
export async function openedReview(
  h: Harness,
  over: Record<string, unknown> = {},
  content: Record<string, unknown> = {},
): Promise<Request> {
  const valid = must(validateNewRequest(shapingReview(over, content)));
  const { value, events } = await transact(h.store.db, h.clock, (unit: RequestUnit) =>
    openInUnit(h.deps, unit, valid),
  );
  await publishAfterCommit(h.bus, events, h.logger);
  return must(value);
}

/** Stores an answer directly; the user entry (Task 6) is not part of the service. */
export async function answerStored(
  h: Harness,
  id: RequestId,
  optionId: string,
  input: { notes?: string; ownAnswer?: string } = {},
): Promise<Request> {
  const repo = h.repo();
  const r = present(await repo.get(id), `request ${id}`);
  const decided = decideAnswer(
    r,
    { ...input, optionId, contentVersion: "x" },
    { contentVersion: "x", findings: { ran: false, findings: [] }, conditions: undefined },
    { now: h.clock.now(), eventId: () => idOf("event", `answer-${id}`) },
  );
  const outcome = must(decided);
  await repo.save(outcome.request, r.version);
  return outcome.request;
}

/** Raises the iterations cap request in one unit and publishes its events. */
export async function raiseStuckStored(h: Harness, cap: IterationStuck): Promise<RequestId> {
  const { value, events } = await transact(h.store.db, h.clock, (unit: RequestUnit) =>
    raiseIterationStuckInUnit(h.deps, unit, cap),
  );
  await publishAfterCommit(h.bus, events, h.logger);
  return value.id;
}

/** Withdraws directly, bypassing the lifecycle. */
export async function withdrawStored(h: Harness, id: RequestId): Promise<void> {
  const repo = h.repo();
  const r = present(await repo.get(id), `request ${id}`);
  const outcome = must(
    decideWithdraw(r, "test", { now: h.clock.now(), eventId: () => idOf("event", "w") }),
  );
  await repo.save(outcome.request, r.version);
}

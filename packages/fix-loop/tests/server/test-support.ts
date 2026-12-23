import type {
  DomainEvent,
  EventType,
  ModelRef,
  ModelTier,
  SessionId,
  UnitId,
} from "@livespec/contracts";
import { InMemoryEventBus, ManualClock, SequentialIdGenerator } from "@livespec/contracts/fakes";
import { EVENT_TYPES, idOf } from "@livespec/contracts";
import { createEffectDispatcher, type EffectHandler, type EffectToRun } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import type { LoopChange, LoopUnit } from "../../src/domain/facts.ts";
import type { FixLoopDb, FixLoopServiceDeps } from "../../src/server/deps.ts";
import { fixLoopEffectHandlers } from "../../src/server/effects.ts";
import { createFixLoopService, type FixLoopService } from "../../src/server/fix-loop-service.ts";
import { sqliteFixLoopRepository } from "../../src/store/fix-loop-repository.ts";
import { fixLoopMigrations } from "../../src/store/migrations.ts";
import {
  FakeLoopChanges,
  FakeLoopGit,
  FakeLoopPack,
  FakeLoopReviews,
  FakeLoopSessions,
  FakeLoopUnits,
} from "../fakes/index.ts";
import { CHANGE, MAIN, PROJECT, UNIT, loopChange, loopUnit } from "../testing/builders.ts";
import { recordingTimers, recordingLogger, recordingTracer } from "./recording.ts";

const isDomainEvent = (e: { readonly type: EventType }): e is DomainEvent =>
  EVENT_TYPES.includes(e.type);

export const API = idOf("unit", "u-2");

export const modelOf = (modelId: string): ModelRef => ({ agentId: idOf("agent", "pi"), modelId });

export function must<T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
}

export const codeOf = (r: { ok: boolean; error?: { code: string } }): string =>
  r.ok ? "ok" : (r.error?.code ?? "");

export const REPORT = { notes: "done", discoveries: [], testsRun: ["bun test form"] };

export const apiUnit = (patch: Partial<LoopUnit> = {}): LoopUnit =>
  loopUnit({ id: API, name: "api", position: 1, ...patch });

/** A migrated store and the fix loop over fakes, started and resumed. */
export async function setupLoop(units: readonly LoopUnit[] = [loopUnit()]) {
  const store = await createTestStore<FixLoopDb>({ modules: [fixLoopMigrations] });
  const changes = new FakeLoopChanges();
  const unitsFake = new FakeLoopUnits();
  const reviews = new FakeLoopReviews();
  const sessions = new FakeLoopSessions();
  const git = new FakeLoopGit();
  const pack = new FakeLoopPack();
  changes.set(loopChange());
  unitsFake.set(CHANGE, units);
  const model = modelOf("m1");
  sessions.decided = { model, tier: "broad", effort: "high" };
  const clock = new ManualClock(new Date("2026-12-25T10:00:00Z"));
  const bus = new InMemoryEventBus();
  const logger = recordingLogger();
  const tracer = recordingTracer();
  const timers = recordingTimers();
  const deps: FixLoopServiceDeps = {
    db: store.db,
    changes,
    units: unitsFake,
    reviews,
    sessions,
    git,
    pack,
    clock,
    ids: new SequentialIdGenerator(),
    bus,
    logger,
    tracer,
    timers,
    turnEnds: (f) => sessions.onTurnEnded(f),
    launchBlocks: (f) => sessions.onLaunchBlocked(f),
  };
  const publishing = new Set<Promise<unknown>>();
  sessions.onEnded((sessionId, reason) => {
    const published = bus.publish([eventOf("session.ended", { sessionId, reason })]);
    publishing.add(published);
    void published.finally(() => publishing.delete(published));
  });

  let events = 0;
  function eventOf(type: EventType, payload: unknown): DomainEvent {
    events += 1;
    const event = {
      id: idOf("event", `test-${events}`),
      type,
      occurredAt: clock.now(),
      projectId: PROJECT,
      payload,
    };
    if (!isDomainEvent(event)) throw new Error(`not a domain event: ${type}`);
    return event;
  }

  let service: FixLoopService;
  let detach: () => void;
  const idle = async () => {
    do {
      await Promise.all(publishing);
      await service.idle();
    } while (publishing.size > 0);
  };
  const create = () => {
    service = createFixLoopService(deps);
    detach = service.attach();
  };
  /** A new service, resuming; the promise is that of `resume`. */
  const start = () => {
    create();
    return service.resume();
  };
  const boot = async () => {
    await start();
    await idle();
  };
  await boot();

  const dispatcher = createEffectDispatcher({
    db: store.db,
    handlers: fixLoopEffectHandlers(deps),
    clock,
    onFailed: () => {},
    onError: (error) => {
      throw error;
    },
  });
  const repo = sqliteFixLoopRepository(store.db);

  const emit = async (type: EventType, payload: unknown) => {
    await bus.publish([eventOf(type, payload)]);
  };
  const setChange = (patch: Partial<LoopChange>) => changes.set(loopChange(patch));

  const h = {
    /** Publishes without waiting for the steps it asks for; for use inside a running step. */
    emit,
    setChange,
    unitIds: units.map((u) => u.id),
    /** Lets queued work run up to the point where it waits for something held. */
    async turns() {
      for (let i = 0; i < 20; i++) await h.repo.build(UNIT);
    },
    async runEffect(effect: EffectToRun) {
      const handlers: Readonly<Record<string, EffectHandler>> = fixLoopEffectHandlers(deps);
      await handlers[effect.kind]?.(effect);
    },
    async rawEffects(): Promise<readonly EffectToRun[]> {
      const rows = await store.db.selectFrom("store_effects").selectAll().orderBy("id").execute();
      return rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        idempotencyKey: r.idempotency_key,
        payload: JSON.parse(r.payload),
      }));
    },
    decide(next: ModelRef, tier: ModelTier) {
      sessions.decided = { model: next, tier, effort: "high" };
    },
    async interrupt() {
      clock.advance(1000);
      setChange({ lastInterruptAt: clock.now() });
      await h.publish("change.interrupted", { changeId: CHANGE });
    },
    /** A successor of `id` for its task, as the pool's recovery stores it. */
    async succeed(id: SessionId): Promise<SessionId> {
      const request = sessions.opened.find((r) => r.id === id);
      if (request === undefined) throw new Error(`unknown session ${id}`);
      const next = idOf("session", `${id}-successor`);
      sessions.set(id, { state: "failed", endReason: "failed" });
      must(await sessions.open({ ...request, id: next }));
      sessions.transfer(id, next);
      return next;
    },
    async modelsOf(taskIds: readonly string[]) {
      const found = await Promise.all(taskIds.map((t) => sessions.ofTask(CHANGE, t)));
      return found.map((s) => s.at(-1)?.model?.modelId);
    },
    store,
    deps,
    repo,
    changes,
    units: unitsFake,
    reviews,
    sessions,
    git,
    pack,
    clock,
    bus,
    logger,
    tracer,
    timers,
    dispatcher,
    idle,
    get service() {
      return service;
    },
    /** Disposes the service, as a stop of the app does. */
    async stop() {
      detach();
      await service.dispose();
    },
    /** A new service on the same store and fakes. */
    boot,
    create,
    start,
    async restart() {
      await h.stop();
      await boot();
    },
    async dispatch(unitId: UnitId = UNIT) {
      clock.advance(1000);
      const result = await service.dispatchUnit(CHANGE, unitId);
      await idle();
      return result;
    },
    async publish(type: EventType, payload: unknown) {
      await emit(type, payload);
      await idle();
    },
    build: (unitId: UnitId = UNIT) => repo.build(unitId),
    async stateOf(unitId: UnitId = UNIT) {
      const state = (await repo.build(unitId))?.state;
      if (state === undefined) return undefined;
      if (state.kind === "halted") return `halted:${state.reason}@${state.round}`;
      if (state.kind === "ended") return `${state.outcome}@${state.round}`;
      return `${state.kind}@${state.round}`;
    },
    /** The implementer session of the unit's newest attempt. */
    async sessionOf(unitId: UnitId = UNIT): Promise<SessionId> {
      const attempt = (await repo.attemptsOfUnit(unitId)).at(-1);
      if (attempt === undefined) throw new Error("no attempt");
      const latest = (await sessions.ofTask(CHANGE, attempt.taskId)).at(-1);
      if (latest === undefined) throw new Error("no session");
      return latest.id;
    },
    async taskOf(unitId: UnitId = UNIT): Promise<string> {
      const attempt = (await repo.attemptsOfUnit(unitId)).at(-1);
      if (attempt === undefined) throw new Error("no attempt");
      return attempt.taskId;
    },
    async endTurn(unitId: UnitId = UNIT) {
      sessions.endTurn(await h.sessionOf(unitId));
      await idle();
    },
    async report(unitId: UnitId = UNIT, raw: unknown = REPORT) {
      const result = await service.submitReport(await h.taskOf(unitId), raw);
      await idle();
      return result;
    },
    /** Reports and ends the turn, so the finish runs. */
    async finishRound(unitId: UnitId = UNIT) {
      must(await h.report(unitId));
      await h.endTurn(unitId);
    },
    /** Scripts a red finish and runs the round to it. */
    async redRound(unitId: UnitId = UNIT) {
      unitsFake.scriptFinish(unitId, { receipt: { outcome: "red" } });
      await h.finishRound(unitId);
    },
    /** Runs the outbox and returns what the main session received. */
    async mainInputs() {
      await dispatcher.runDue();
      return sessions.inputsOf(MAIN);
    },
    async openMain(id: SessionId = MAIN) {
      must(
        await sessions.open({
          id,
          taskId: `main:${id}`,
          projectId: PROJECT,
          changeId: CHANGE,
          role: "implementer",
          cwd: "/work",
          work: { kind: "scout" },
          brief: { kind: "scout" },
          phaseKind: "build",
        }),
      );
    },
    taskInputs: async (sessionId: SessionId) =>
      sessions.inputsOf(sessionId).filter((i) => i.key.startsWith("fix-loop:task:")),
    async dispose() {
      await h.stop();
      await store.dispose();
    },
  };
  await h.openMain();
  return h;
}

export type Loop = Awaited<ReturnType<typeof setupLoop>>;

/** Sessions the loop opened, the main one left out. */
export const implementers = (h: Loop) =>
  h.sessions.opened.filter((r) => !r.taskId.startsWith("main:"));

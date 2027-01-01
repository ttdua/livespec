import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err, type ChangeId } from "@livespec/contracts";
import { createEffectDispatcher } from "@livespec/store";
import { createChangesService } from "../../src/server/changes-service.ts";
import { CHANGE_MESSAGE_EFFECT, changeEffectHandlers } from "../../src/server/messages.ts";
import type { ChangeUnits, InputSink } from "../../src/server/ports.ts";
import {
  codeOf,
  create,
  moveTo,
  must,
  phaseOf,
  present,
  setupChanges,
  started,
  type Harness,
} from "./test-support.ts";

let current: Harness | undefined;
const setup = async (options?: Parameters<typeof setupChanges>[0]) =>
  (current = await setupChanges(options));
afterEach(() => current?.dispose());

const dispatcherOf = (h: Harness) =>
  createEffectDispatcher({
    db: h.store.db,
    handlers: changeEffectHandlers(h.deps),
    clock: h.clock,
    onFailed: () => {},
    onError: (error) => {
      throw error;
    },
  });

/** Runs the effects that are due. */
const runEffects = (h: Harness) => dispatcherOf(h).runDue();

const effects = (h: Harness) =>
  h.store.db
    .selectFrom("store_effects")
    .select(["kind", "idempotency_key", "state", "last_error"])
    .orderBy("id")
    .execute();

/** The messages the change was sent, without its context and phase entries. */
const messages = (h: Harness, id: ChangeId) =>
  h.inputs.inputs.filter((i) => /:(resumed|unblocked):/.test(i.key) && i.key.includes(`:${id}:`));

const sessionOf = async (h: Harness, id: ChangeId) =>
  present(await h.sessions.current(id), "the main session");

async function pauseAndResume(h: Harness, id: ChangeId) {
  must(await h.service.pause(id, "user"));
  return must(await h.service.resume(id, "user"));
}

describe("Message on Resume", () => {
  test("Resume wakes the main agent", async () => {
    const h = await setup();
    const { id, projectId } = await started(h, "x");
    const { version } = await pauseAndResume(h, id);
    expect(await effects(h)).toMatchObject([
      { kind: CHANGE_MESSAGE_EFFECT, idempotency_key: `change:${id}:resumed:${version}` },
    ]);
    expect(messages(h, id)).toEqual([]);
    await runEffects(h);
    const sent = messages(h, id);
    expect(sent).toMatchObject([
      { projectId, sessionId: await sessionOf(h, id), class: "instruction" },
    ]);
    expect(sent[0]?.trigger).toBeUndefined();
    expect(sent[0]?.text).toBe(
      "The change was resumed. Read get_status and continue. If a dependency held next_phase, call it again.",
    );
  });

  test("Paused again before the message", async () => {
    const h = await setup();
    const { id } = await started(h, "x");
    await pauseAndResume(h, id);
    must(await h.service.pause(id, "user"));
    await runEffects(h);
    expect(messages(h, id)).toEqual([]);
    must(await h.service.resume(id, "user"));
    await runEffects(h);
    expect(messages(h, id)).toHaveLength(1);
  });

  test("two Resumes before the effects run send one message, a later one another", async () => {
    const h = await setup();
    const { id } = await started(h, "x");
    await pauseAndResume(h, id);
    await pauseAndResume(h, id);
    expect(await runEffects(h)).toBe(2);
    expect(messages(h, id)).toHaveLength(1);
    await pauseAndResume(h, id);
    await runEffects(h);
    expect(messages(h, id)).toHaveLength(2);
  });

  test("Resuming a running change", async () => {
    const h = await setup();
    const { id } = await started(h, "x");
    must(await h.service.resume(id, "user"));
    expect(await effects(h)).toEqual([]);
  });

  test("a closed change is told nothing", async () => {
    const h = await setup();
    const { id } = await started(h, "x");
    await pauseAndResume(h, id);
    must(await h.service.abandon(id, "user"));
    await runEffects(h);
    expect(messages(h, id)).toEqual([]);
  });

  test("Message survives a stop", async () => {
    const h = await setup();
    const { id } = await started(h, "x");
    await pauseAndResume(h, id);
    await h.store.db.updateTable("store_effects").set({ state: "running" }).execute();
    for (let starts = 1; starts <= 2; starts++) {
      const dispatcher = dispatcherOf(h);
      await dispatcher.start();
      await dispatcher.stop();
    }
    expect(messages(h, id)).toHaveLength(1);
    expect(await effects(h)).toMatchObject([{ state: "done" }]);
  });

  test("Session replaced meanwhile", async () => {
    const h = await setup();
    const { id } = await started(h, "x");
    const earlier = await sessionOf(h, id);
    await pauseAndResume(h, id);
    must(await h.service.replaceMainSession(id, "user"));
    await runEffects(h);
    const successor = await sessionOf(h, id);
    expect(successor).not.toBe(earlier);
    expect(messages(h, id).map((i) => i.sessionId)).toEqual([successor]);
  });

  test("no main session ends the effect with a warning", async () => {
    const h = await setup();
    const { id, projectId } = await create(h, "x");
    h.sessions.failNext();
    must(await h.service.start(id, "user"));
    await pauseAndResume(h, id);
    h.logger.logs.length = 0;
    await runEffects(h);
    expect(await effects(h)).toMatchObject([{ state: "done", last_error: null }]);
    expect(h.logger.logs).toEqual([
      {
        level: "warn",
        msg: "change message skipped",
        fields: { changeId: id, projectId, code: "no-main-session" },
      },
    ]);
  });

  test("a session that is gone ends the effect with a warning and no retry", async () => {
    const h = await setup();
    const { id, projectId } = await started(h, "x");
    const sessionId = await sessionOf(h, id);
    await pauseAndResume(h, id);
    let attempts = 0;
    const sink: InputSink = h.inputs;
    sink.enqueue = async () => {
      attempts += 1;
      return err(domainError("session-not-found", "gone"));
    };
    h.logger.logs.length = 0;
    await runEffects(h);
    h.clock.advance(60_000);
    expect(await runEffects(h)).toBe(0);
    expect(attempts).toBe(1);
    expect(await effects(h)).toMatchObject([{ state: "done", last_error: null }]);
    expect(h.logger.logs).toEqual([
      {
        level: "warn",
        msg: "change message skipped",
        fields: { changeId: id, projectId, sessionId, code: "no-main-session" },
      },
    ]);
  });

  test("an enqueue failure is retried and its stored error holds a code only", async () => {
    const h = await setup();
    const { id } = await started(h, "x");
    await pauseAndResume(h, id);
    const enqueue = h.inputs.enqueue.bind(h.inputs);
    h.inputs.enqueue = async () => {
      throw new Error("the text of the message");
    };
    await runEffects(h);
    expect(await effects(h)).toMatchObject([
      { state: "pending", last_error: "changes.message failed: enqueue-failed" },
    ]);
    h.inputs.enqueue = enqueue;
    h.clock.advance(60_000);
    h.inputs.failNext();
    await runEffects(h);
    expect(await effects(h)).toMatchObject([
      { state: "pending", last_error: "changes.message failed: invalid-input" },
    ]);
    h.clock.advance(60_000);
    await runEffects(h);
    expect(await effects(h)).toMatchObject([{ state: "done" }]);
    expect(messages(h, id)).toHaveLength(1);
  });

  test("a failed write stores no message", async () => {
    const h = await setup();
    const { id } = await started(h, "x");
    must(await h.service.pause(id, "user"));
    const units: ChangeUnits = {
      transact: (work) =>
        h.deps.units.transact(async (unit, bound) => {
          await work(unit, bound);
          throw new Error("disk full");
        }),
    };
    const service = createChangesService({ ...h.deps, units });
    await expect(service.resume(id, "user")).rejects.toThrow("disk full");
    expect(await effects(h)).toEqual([]);
  });
});

describe("Message after the last dependency is merged", () => {
  /** Merges a change that is in `ship` or can walk there. */
  async function merge(h: Harness, id: ChangeId) {
    await moveTo(h, id, "ship");
    h.gates.approve(id, "ship", 1);
    must(await h.service.recordMerge(id, "abc"));
  }

  /** Change `b` in `plan`, refused to build because `a` and `c` are not merged. */
  async function waiting() {
    const h = await setup();
    const a = await started(h, "a");
    const c = await started(h, "c");
    const b = await started(h, "b", { dependsOn: [a.id, c.id] });
    await moveTo(h, b.id, "plan");
    expect(codeOf(await h.service.nextPhase(b.id, "agent"))).toBe("phase-incomplete");
    return { h, a, b, c };
  }

  test("Last dependency is merged", async () => {
    const { h, a, b, c } = await waiting();
    await merge(h, a.id);
    expect(await effects(h)).toEqual([]);
    await merge(h, c.id);
    expect(await effects(h)).toMatchObject([
      {
        kind: CHANGE_MESSAGE_EFFECT,
        idempotency_key: `change:${b.id}:unblocked:${c.id}:plan:1`,
      },
    ]);
    await runEffects(h);
    const sent = messages(h, b.id);
    expect(sent).toMatchObject([{ sessionId: await sessionOf(h, b.id), class: "signal" }]);
    expect(sent[0]?.trigger).toBeUndefined();
    expect(sent[0]?.text).toBe(
      `The dependency ${c.name} is merged. No dependency blocks this change any more. If next_phase was refused for it, call it again.`,
    );
    expect(phaseOf(must(await h.service.nextPhase(b.id, "agent"))).phaseId).toBe("build");
  });

  test("Change that did not try to move", async () => {
    const h = await setup();
    const a = await started(h, "a");
    await started(h, "b", { dependsOn: [a.id] });
    await create(h, "draft", { dependsOn: [a.id] });
    await merge(h, a.id);
    expect(await effects(h)).toEqual([]);
  });

  test("a wait of an earlier phase iteration does not count", async () => {
    const { h, a, b, c } = await waiting();
    must(await h.service.returnToPhase(b.id, { phaseId: "define", reason: "r" }, "agent"));
    await moveTo(h, b.id, "plan");
    await merge(h, a.id);
    await merge(h, c.id);
    expect(await effects(h)).toEqual([]);
  });

  test("a paused dependent is told by its Resume only", async () => {
    const { h, a, b, c } = await waiting();
    must(await h.service.pause(b.id, "user"));
    await merge(h, a.id);
    await merge(h, c.id);
    expect(await effects(h)).toEqual([]);
    must(await h.service.resume(b.id, "user"));
    await runEffects(h);
    expect(messages(h, b.id)).toMatchObject([{ class: "instruction" }]);
  });

  test("a dependent paused after the merge is told by its Resume only", async () => {
    const { h, a, b, c } = await waiting();
    await merge(h, a.id);
    await merge(h, c.id);
    must(await h.service.pause(b.id, "user"));
    await runEffects(h);
    expect(messages(h, b.id)).toEqual([]);
    must(await h.service.resume(b.id, "user"));
    await runEffects(h);
    expect(messages(h, b.id)).toMatchObject([{ class: "instruction" }]);
  });

  test("a dependent in define with dependencyBlock start is woken", async () => {
    const h = await setup({ rules: { dependencyBlock: "start", planGate: "on-escalation" } });
    const a = await started(h, "a");
    const b = await started(h, "b");
    must(await h.service.setDependencies(b.id, [a.id], "user"));
    expect(codeOf(await h.service.nextPhase(b.id, "agent"))).toBe("phase-incomplete");
    await merge(h, a.id);
    await runEffects(h);
    expect(messages(h, b.id).map((i) => i.key)).toEqual([
      `change:${b.id}:unblocked:${a.id}:define:1`,
    ]);
  });

  test("a dependent that left the phase before the effect ran gets nothing", async () => {
    const { h, a, b, c } = await waiting();
    await merge(h, a.id);
    await merge(h, c.id);
    must(await h.service.nextPhase(b.id, "agent"));
    await runEffects(h);
    expect(messages(h, b.id)).toEqual([]);
    expect((await effects(h)).map((e) => e.state)).toEqual(["done"]);
  });

  test("a dependent that got another open dependency waits for that one", async () => {
    const { h, a, b, c } = await waiting();
    const d = await started(h, "d");
    await merge(h, a.id);
    await merge(h, c.id);
    must(await h.service.setDependencies(b.id, [a.id, c.id, d.id], "user"));
    await runEffects(h);
    expect(messages(h, b.id)).toEqual([]);
    await merge(h, d.id);
    await runEffects(h);
    expect(messages(h, b.id).map((i) => i.key)).toEqual([
      `change:${b.id}:unblocked:${d.id}:plan:1`,
    ]);
  });

  test("a merge that is refused tells nobody", async () => {
    const { h, a, b, c } = await waiting();
    await merge(h, a.id);
    await moveTo(h, c.id, "ship");
    h.gates.approve(c.id, "ship", 1);
    h.closing.refuseMerge([{ source: "durable-docs", code: "spec-conflict", message: "m" }]);
    expect(codeOf(await h.service.recordMerge(c.id, "abc"))).toBe("phase-incomplete");
    expect(await effects(h)).toEqual([]);
    expect(messages(h, b.id)).toEqual([]);
  });

  test("Merged while the move is refused", async () => {
    const h = await setup();
    const a = await started(h, "a");
    const b = await started(h, "b", { dependsOn: [a.id] });
    await moveTo(h, a.id, "ship");
    h.gates.approve(a.id, "ship", 1);
    await moveTo(h, b.id, "plan");
    const service = createChangesService({
      ...h.deps,
      units: {
        transact: async (work) => {
          const refused = await h.deps.units.transact(work);
          must(await h.service.recordMerge(a.id, "abc"));
          return refused;
        },
      },
    });
    expect(codeOf(await service.nextPhase(b.id, "agent"))).toBe("phase-incomplete");
    await runEffects(h);
    expect(messages(h, b.id)).toHaveLength(1);
  });
});

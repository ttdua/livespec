import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { SequentialIdGenerator } from "@livespec/contracts/fakes";
import { InMemoryQualitySignals } from "../fakes/quality-signals.ts";
import { memoryDeciderStore } from "../fakes/memory-store.ts";
import {
  buildKit,
  context,
  rulesSession,
  sessionAnswer,
  sessionRequest,
} from "../testing/service-kit.ts";
import { BASIC_HEAVY, HIGH_HEAVY } from "../testing/tuning-windows.ts";
import { tuningKit } from "../testing/tuning-kit.ts";
import type { DeciderStore } from "../../src/server/ports.ts";
import { createTuningService } from "../../src/server/tuning.ts";

/** A tuning service sharing the decider kit's store, bus, clock, logger and tracer. */
async function attachedKit(store?: DeciderStore) {
  const kit = await buildKit(
    store === undefined ? { entryIds: ["A"] } : { store, entryIds: ["A"] },
  );
  const tuning = createTuningService({
    store: kit.store,
    quality: new InMemoryQualitySignals(),
    clock: kit.clock,
    ids: new SequentialIdGenerator(),
    bus: kit.bus,
    logger: kit.logger,
    tracer: kit.tracer,
  });
  const detach = tuning.attach(kit.bus);
  return { kit, tuning, detach };
}

const tuneSpans = (spans: readonly { name: string }[]) =>
  spans.filter((s) => s.name === "deciders.tune");

describe("tuning subscriber", () => {
  test("Step after a decision", async () => {
    const { kit, tuning } = await attachedKit();
    kit.decider("A").answerNext("session", sessionAnswer);
    const r = await kit.list.decideSession(sessionRequest(), context(), () => rulesSession());
    expect(r.ok).toBe(true);
    await tuning.idle();
    expect(tuneSpans(kit.tracer.spans)).toHaveLength(1);
  });

  test("a build-mode decision runs no step", async () => {
    const { kit, tuning } = await attachedKit();
    await kit.bus.publish([
      {
        id: idOf("event", "e-1"),
        type: "decider.decided",
        occurredAt: kit.clock.now(),
        projectId: idOf("project", "p"),
        payload: { decision: "build-mode", entry: "A", failedEntries: [] },
      },
    ]);
    await tuning.idle();
    expect(tuneSpans(kit.tracer.spans)).toEqual([]);
  });

  test("detach stops the steps", async () => {
    const { kit, tuning, detach } = await attachedKit();
    detach();
    kit.decider("A").answerNext("session", sessionAnswer);
    await kit.list.decideSession(sessionRequest(), context(), () => rulesSession());
    await tuning.idle();
    expect(tuneSpans(kit.tracer.spans)).toEqual([]);
  });

  test("Failing step", async () => {
    const inner = memoryDeciderStore();
    const gate = Promise.withResolvers<void>();
    const store: DeciderStore = {
      ...inner,
      listTuningDecisions: async () => {
        await gate.promise;
        throw new Error("store read failed");
      },
    };
    const { kit, tuning } = await attachedKit(store);
    kit.decider("A").answerNext("session", sessionAnswer);
    const r = await kit.list.decideSession(sessionRequest(), context(), () => rulesSession());
    expect(r.ok).toBe(true);
    gate.resolve();
    await tuning.idle();
    expect(kit.logger.lines.filter((l) => l.msg === "tuning step failed")).toHaveLength(1);
    expect(await inner.listHistory({ limit: 10 })).toEqual([]);
  });

  test("Failing quality read blocks only lowering", async () => {
    const k = await tuningKit();
    await k.add("budget", { effort: HIGH_HEAVY });
    await k.service.step();
    await k.add("budget", { effort: HIGH_HEAVY });
    await k.add("standard", { tier: BASIC_HEAVY });
    k.quality.fail();
    await k.service.step();
    const history = await k.store.listHistory({ limit: 10 });
    expect(history.map((e) => [e.parameter, e.mode, e.cause])).toEqual([
      ["tier-cuts", "standard", "tune"],
    ]);
    const budget = (await k.store.getTuningStates()).find(
      (s) => s.parameter === "effort-cuts" && s.mode === "budget",
    );
    expect(budget?.pending?.reason).toBe("quality unavailable");
    expect(k.warnings("tuning quality read failed")).toHaveLength(1);
  });
});

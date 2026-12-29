import { afterEach, describe, expect, test } from "bun:test";
import { deliverPhaseEntry, phaseEntryKey, phaseTriggerOf } from "../../src/server/phase-entry.ts";
import { P1, must, present, setupChanges, started, type Harness } from "./test-support.ts";

let current: Harness | undefined;
const setup = async () => (current = await setupChanges());
afterEach(() => current?.dispose());

const fresh = async (h: Harness) => {
  const change = await started(h, "x");
  h.inputs.inputs.length = 0;
  h.phaseEntries.calls.length = 0;
  return must(await h.service.get(change.id));
};

const warnings = (h: Harness) => h.logger.logs.filter((l) => l.level === "warn");

describe("Phase entry Input", () => {
  test("Phase entry reaches the successor", async () => {
    const h = await setup();
    const change = await fresh(h);
    h.sessions.end(change.id);
    const successor = must(await h.sessions.replaceEnded(change.id)).session;
    h.gates.approve(change.id, "define", 1);
    must(await h.service.nextPhase(change.id, "agent"));
    expect(h.inputs.inputs.map((i) => [i.sessionId, i.key])).toEqual([
      [successor, `change:${change.id}:phase:plan:1`],
    ]);
  });
});

describe("deliverPhaseEntry", () => {
  test("a milestone entry carries the phase trigger", async () => {
    const h = await setup();
    const change = await fresh(h);
    const key = phaseEntryKey(change.id, { phaseId: "define", iteration: 1 });
    expect(key).toBe(`change:${change.id}:phase:define:1`);
    expect((await deliverPhaseEntry(h.deps, change, { milestone: true })).ok).toBe(true);
    expect(h.inputs.inputs).toMatchObject([
      { key, text: "phase:define:1", trigger: phaseTriggerOf(key) },
    ]);
    expect(phaseTriggerOf(key)).toEqual({ kind: "phase", id: key });
  });

  test("a non-milestone entry has no trigger", async () => {
    const h = await setup();
    const change = await fresh(h);
    await deliverPhaseEntry(h.deps, change, { milestone: false });
    expect(present(h.inputs.inputs[0], "the input").trigger).toBeUndefined();
  });

  test("an unavailable render stores no Input and logs ids and code", async () => {
    const h = await setup();
    const change = await fresh(h);
    h.phaseEntries.failNext();
    const result = await deliverPhaseEntry(h.deps, change, { milestone: true });
    expect(!result.ok && result.error.code).toBe("unavailable");
    expect(h.inputs.inputs).toEqual([]);
    expect(warnings(h)).toHaveLength(1);
    expect(warnings(h)[0]?.fields).toMatchObject({
      changeId: change.id,
      projectId: change.projectId,
      code: "unavailable",
    });
  });

  test("a throwing render is logged by code and never throws", async () => {
    const h = await setup();
    const change = await fresh(h);
    h.phaseEntries.render = async () => {
      throw new Error("disk full");
    };
    const result = await deliverPhaseEntry(h.deps, change, { milestone: true });
    expect(!result.ok && result.error.code).toBe("unavailable");
    expect(h.inputs.inputs).toEqual([]);
    expect(warnings(h)[0]?.fields).toEqual({
      call: "PhaseEntries.render",
      code: "render-threw",
      changeId: change.id,
      projectId: change.projectId,
    });
  });

  test("a throwing enqueue is logged by code and never throws", async () => {
    const h = await setup();
    const change = await fresh(h);
    h.inputs.enqueue = async () => {
      throw new Error("pool gone");
    };
    const result = await deliverPhaseEntry(h.deps, change, { milestone: true });
    expect(!result.ok && result.error.code).toBe("unavailable");
    expect(warnings(h)[0]?.fields).toMatchObject({
      call: "InputSink.enqueue",
      code: "enqueue-threw",
      changeId: change.id,
    });
  });

  test("a refused enqueue is the same failure", async () => {
    const h = await setup();
    const change = await fresh(h);
    h.inputs.failNext();
    const result = await deliverPhaseEntry(h.deps, change, { milestone: true });
    expect(!result.ok && result.error.code).toBe("unavailable");
    expect(warnings(h)[0]?.fields).toMatchObject({ changeId: change.id, code: "invalid-input" });
  });

  test("no main session renders nothing", async () => {
    const h = await setup();
    h.sessions.failNext();
    const created = must(
      await h.service.create(
        { projectId: P1, base: "y", context: { summary: "s", references: [] } },
        "user",
      ),
    );
    const change = must(await h.service.start(created.id, "user"));
    h.logger.logs.length = 0;
    const result = await deliverPhaseEntry(h.deps, change, { milestone: true });
    expect(!result.ok && result.error.code).toBe("no-main-session");
    expect(h.phaseEntries.calls).toEqual([]);
    expect(warnings(h)).toHaveLength(1);
  });

  test("Repeated entry is enqueued once", async () => {
    const h = await setup();
    const change = await fresh(h);
    await deliverPhaseEntry(h.deps, change, { milestone: true });
    await deliverPhaseEntry(h.deps, change, { milestone: true });
    expect(h.inputs.inputs).toHaveLength(1);
  });
});

import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import {
  decideAbandon,
  decideAppendContext,
  decideDependencies,
  decideInterrupt,
  decidePause,
  decidePriority,
  decideResume,
  decideSessionOpened,
  decideSessionReplaced,
  decideStart,
} from "./lifecycle.ts";
import type { Decision } from "./decision.ts";
import {
  FLOW,
  PIN,
  NOW,
  cid,
  closedAbandoned,
  closedMerged,
  facts,
  notStarted,
  startedAt,
  types,
} from "./testkit.ts";

const startInput = {
  pin: PIN,
  flow: FLOW,
  dependencyBlock: "build" as const,
  unmerged: [] as ReturnType<typeof cid>[],
};

function value(d: Decision) {
  if (!d.ok) throw new Error(`refused: ${d.error.code}`);
  return d.value;
}
function code(d: Decision) {
  if (d.ok) throw new Error("expected refusal");
  return d.error.code;
}

describe("decideStart", () => {
  test("pins the pack and enters the first phase", () => {
    const v = value(decideStart(notStarted(), startInput, facts()));
    expect(v.change.state).toMatchObject({
      stage: "started",
      pin: PIN,
      phase: { phaseId: "define", kind: "specify", iteration: 1 },
      paused: false,
      sessionGeneration: 1,
      changeIterations: 0,
      leftPlan: false,
      phaseIterations: { define: 1 },
    });
    expect(v.change.version).toBe(2);
    expect(v.steps.map((s) => s.kind)).toEqual(["started", "phase-entered"]);
    expect(v.steps[1]).toMatchObject({
      phaseId: "define",
      phaseKind: "specify",
      iteration: 1,
      actor: "user",
    });
    expect(types(v.events)).toEqual(["change.started", "change.phase-entered"]);
  });

  test("refusals", () => {
    expect(code(decideStart(notStarted(), startInput, facts("agent")))).toBe("actor-not-allowed");
    expect(code(decideStart(startedAt("define"), startInput, facts()))).toBe("change-started");
    expect(code(decideStart(closedMerged(), startInput, facts()))).toBe("change-closed");
  });

  test("start rule names unmerged dependencies; build rule lets it start", () => {
    const unmerged = [cid("d1"), cid("d2")];
    const refused = decideStart(
      notStarted(),
      { ...startInput, dependencyBlock: "start", unmerged },
      facts(),
    );
    expect(code(refused)).toBe("dependencies-not-merged");
    if (!refused.ok) expect(refused.error.details).toEqual({ dependencies: unmerged });
    const allowed = decideStart(
      notStarted(),
      { ...startInput, dependencyBlock: "build", unmerged },
      facts(),
    );
    expect(allowed.ok).toBe(true);
  });

  test("a pin whose flow has no phase is refused", () => {
    const empty = { ...startInput, flow: { ...FLOW, phases: [] } };
    expect(code(decideStart(notStarted(), empty, facts()))).toBe("pack-not-installed");
  });
});

describe("pause and resume", () => {
  test("pause then resume", () => {
    const paused = value(decidePause(startedAt("build"), facts()));
    expect(paused.change.state).toMatchObject({ paused: true });
    expect(paused.steps.map((s) => s.kind)).toEqual(["paused"]);
    expect(types(paused.events)).toEqual(["change.paused"]);
    const resumed = value(decideResume(paused.change, facts()));
    expect(resumed.change.state).toMatchObject({ paused: false });
    expect(types(resumed.events)).toEqual(["change.resumed"]);
  });

  test("no-op twice", () => {
    const paused = value(decidePause(startedAt("build"), facts())).change;
    const again = value(decidePause(paused, facts()));
    expect(again).toMatchObject({ change: paused, steps: [], events: [] });
    const running = startedAt("build");
    expect(value(decideResume(running, facts()))).toMatchObject({
      change: running,
      steps: [],
      events: [],
    });
  });

  test("not started and closed", () => {
    expect(code(decidePause(notStarted(), facts()))).toBe("not-started");
    expect(code(decideResume(notStarted(), facts()))).toBe("not-started");
    expect(code(decidePause(closedMerged(), facts()))).toBe("change-closed");
    expect(code(decideResume(closedAbandoned(), facts()))).toBe("change-closed");
  });
});

describe("decideInterrupt", () => {
  test("records the interrupt and keeps the phase", () => {
    const c = startedAt("build");
    const v = value(decideInterrupt(c, facts()));
    expect(v.change).toBe(c);
    expect(v.steps.map((s) => s.kind)).toEqual(["interrupted"]);
    expect(types(v.events)).toEqual(["change.interrupted"]);
  });

  test("refusals", () => {
    expect(code(decideInterrupt(notStarted(), facts()))).toBe("not-started");
    expect(code(decideInterrupt(closedMerged(), facts()))).toBe("change-closed");
    const { mainSession: _drop, ...rest } = startedAt("build").state as Extract<
      ReturnType<typeof startedAt>["state"],
      { stage: "started" }
    >;
    expect(code(decideInterrupt(notStarted({ state: rest }), facts()))).toBe("no-main-session");
  });
});

describe("decideAbandon", () => {
  test("not started or started", () => {
    const a = value(decideAbandon(notStarted(), facts()));
    expect(a.change.state).toEqual({
      stage: "closed",
      outcome: { kind: "abandoned" },
      closedAt: NOW,
    });
    expect(types(a.events)).toEqual(["change.abandoned"]);
    const b = value(decideAbandon(startedAt("plan"), facts()));
    expect(b.change.state).toMatchObject({
      stage: "closed",
      pin: PIN,
      phase: { phaseId: "plan" },
      outcome: { kind: "abandoned" },
    });
    expect(b.steps.map((s) => s.kind)).toEqual(["abandoned"]);
  });

  test("closed is refused", () => {
    expect(code(decideAbandon(closedMerged(), facts()))).toBe("change-closed");
  });
});

describe("decideAppendContext", () => {
  test("appends a note to a not-started change", () => {
    const v = value(decideAppendContext(notStarted(), "use redis", facts()));
    expect(v.change.context.notes).toEqual(["use redis"]);
    expect(v.steps.map((s) => s.kind)).toEqual(["context-amended"]);
    expect(v.events.map((e) => [e.type, (e.payload as { step?: string }).step])).toEqual([
      ["change.step-recorded", "context-amended"],
    ]);
  });

  test("started and closed are refused; blank note is invalid", () => {
    expect(code(decideAppendContext(startedAt("define"), "n", facts()))).toBe("change-started");
    expect(code(decideAppendContext(closedMerged(), "n", facts()))).toBe("change-closed");
    expect(code(decideAppendContext(notStarted(), "  ", facts()))).toBe("invalid-change");
  });
});

describe("decidePriority", () => {
  test("changes, no-ops, and refuses closed", () => {
    const v = value(decidePriority(notStarted(), "urgent", facts()));
    expect(v.change.priority).toBe("urgent");
    expect(v.steps.map((s) => s.kind)).toEqual(["priority-changed"]);
    expect(v.events[0]).toMatchObject({
      type: "change.priority-changed",
      payload: { priority: "urgent" },
    });
    expect(value(decidePriority(notStarted(), "normal", facts())).steps).toEqual([]);
    expect(code(decidePriority(closedMerged(), "high", facts()))).toBe("change-closed");
  });
});

describe("decideDependencies", () => {
  const graph = new Map([
    [cid("a"), [cid("b")]],
    [cid("b"), [cid("c")]],
  ]);
  test("replaces the list", () => {
    const v = value(decideDependencies(notStarted(), [cid("x")], new Map(), facts()));
    expect(v.change.dependsOn).toEqual([cid("x")]);
    expect(types(v.events)).toEqual(["change.dependencies-changed"]);
  });

  test("equal list is a no-op", () => {
    const c = notStarted({ dependsOn: [cid("x")] });
    expect(value(decideDependencies(c, [cid("x")], new Map(), facts())).steps).toEqual([]);
  });

  test("cycle names the cycle; self is a cycle", () => {
    const c = notStarted({ id: cid("c") });
    const refused = decideDependencies(c, [cid("a")], graph, facts());
    expect(code(refused)).toBe("dependency-cycle");
    if (!refused.ok)
      expect(refused.error.details).toEqual({ cycle: [cid("c"), cid("a"), cid("b")] });
    expect(code(decideDependencies(c, [cid("c")], new Map(), facts()))).toBe("dependency-cycle");
  });

  test("closed is refused", () => {
    expect(code(decideDependencies(closedMerged(), [], new Map(), facts()))).toBe("change-closed");
  });
});

describe("main session decisions", () => {
  const s1 = idOf("session", "s-1");
  const s2 = idOf("session", "s-2");
  test("session opened is stored once", () => {
    const { mainSession: _d, ...rest } = startedAt("define").state as Extract<
      ReturnType<typeof startedAt>["state"],
      { stage: "started" }
    >;
    const bare = notStarted({ state: rest });
    const v = value(decideSessionOpened(bare, s1, facts()));
    expect(v.change.state).toMatchObject({ mainSession: s1 });
    expect(v.steps.map((s) => s.kind)).toEqual(["session-opened"]);
    expect(v.events[0]).toMatchObject({
      type: "change.step-recorded",
      payload: { step: "session-opened" },
    });
    expect(value(decideSessionOpened(v.change, s1, facts())).steps).toEqual([]);
    expect(code(decideSessionOpened(notStarted(), s1, facts()))).toBe("not-started");
  });

  test("session replaced bumps the generation", () => {
    const v = value(decideSessionReplaced(startedAt("define"), s2, facts()));
    expect(v.change.state).toMatchObject({ mainSession: s2, sessionGeneration: 2 });
    expect(v.steps.map((s) => s.kind)).toEqual(["session-replaced"]);
    expect(v.events[0]).toMatchObject({
      type: "change.session-replaced",
      payload: { sessionId: s2 },
    });
  });

  test("replace without a session is refused", () => {
    const { mainSession: _d, ...rest } = startedAt("define").state as Extract<
      ReturnType<typeof startedAt>["state"],
      { stage: "started" }
    >;
    expect(code(decideSessionReplaced(notStarted({ state: rest }), s2, facts()))).toBe(
      "no-main-session",
    );
  });
});

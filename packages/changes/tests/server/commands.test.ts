import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type ChangeId } from "@livespec/contracts";
import { attachProjectors } from "@livespec/store";
import { sqliteChangeRepositories } from "../../src/store/index.ts";
import {
  P1,
  P2,
  PIN_V2,
  codeOf,
  create,
  moveTo,
  must,
  newChange,
  phaseOf,
  present,
  rowOf,
  setupChanges,
  started,
  type Harness,
} from "./test-support.ts";

let current: Harness | undefined;
const setup = async (options?: Parameters<typeof setupChanges>[0]) =>
  (current = await setupChanges(options));
afterEach(() => current?.dispose());

const kinds = async (h: Harness, id: ChangeId) => (await h.service.timeline(id)).map((s) => s.kind);

describe("Creating a change", () => {
  test("New change is not started", async () => {
    const h = await setup();
    const change = await create(h, "rate-limit");
    expect(change).toMatchObject({ name: "rate-limit", priority: "normal", dependsOn: [] });
    expect(change.state).toEqual({ stage: "not-started" });
    expect(change.createdAt).toEqual(h.clock.now());
    expect(must(await h.service.get(change.id))).toEqual(change);
    expect(await kinds(h, change.id)).toEqual(["created"]);
    expect(h.bus.published).toHaveLength(1);
    expect(h.bus.published[0]).toMatchObject({
      type: "change.created",
      projectId: P1,
      payload: { changeId: change.id, name: "rate-limit" },
    });
  });

  test("change.created carries the shaping id when given", async () => {
    const h = await setup();
    const change = await create(h, "shaped", { shapingId: "shaping-1" });
    expect(change.shapingId).toBe(idOf("shaping", "shaping-1"));
    expect(h.bus.published[0]?.payload).toEqual({
      changeId: change.id,
      name: "shaped",
      shapingId: idOf("shaping", "shaping-1"),
    });
  });

  test("Repeated idempotency key", async () => {
    const h = await setup();
    const first = await create(h, "from-shaping", { key: "shaping:s-1:0" });
    const second = await create(h, "from-shaping", { key: "shaping:s-1:0" });
    expect(second).toEqual(first);
    expect(await h.service.listChanges(P1)).toHaveLength(1);
    expect(h.bus.published).toHaveLength(1);
  });

  test("Unknown dependency", async () => {
    const h = await setup();
    const result = await h.service.create(newChange("x", { dependsOn: ["change-404"] }), "user");
    expect(codeOf(result)).toBe("dependency-not-found");
    expect(await h.service.listChanges(P1)).toEqual([]);
  });

  test("a dependency of another project is not found", async () => {
    const h = await setup();
    const other = await create(h, "other", { projectId: P2 });
    const result = await h.service.create(newChange("x", { dependsOn: [other.id] }), "user");
    expect(codeOf(result)).toBe("dependency-not-found");
  });

  test("follow-up-not-found and follow-up-not-closed", async () => {
    const h = await setup();
    const open = await create(h, "open");
    const missing = await h.service.create(newChange("x", { followUpOf: "change-404" }), "user");
    expect(codeOf(missing)).toBe("follow-up-not-found");
    const notClosed = await h.service.create(newChange("x", { followUpOf: open.id }), "user");
    expect(codeOf(notClosed)).toBe("follow-up-not-closed");
    must(await h.service.abandon(open.id, "user"));
    const followUp = await create(h, "x", { followUpOf: open.id });
    expect(followUp.followUpOf).toBe(open.id);
  });

  test("A taken name gets the next suffix", async () => {
    const h = await setup();
    await create(h, "add-login");
    const second = await create(h, "add-login");
    must(await h.service.abandon(second.id, "user"));
    expect(second.name).toBe("add-login-2");
    expect((await create(h, "add-login")).name).toBe("add-login-3");
  });

  test("Names of another project do not count", async () => {
    const h = await setup();
    await create(h, "add-login");
    expect((await create(h, "add-login", { projectId: P2 })).name).toBe("add-login");
  });

  test("A long base is cut to fit the suffix", async () => {
    const h = await setup();
    const base = "abcdefghij-abcdefghij-abcdefghij-abcdefgh";
    expect(base).toHaveLength(41);
    await create(h, base);
    const name = (await create(h, base)).name;
    expect(name.endsWith("-2")).toBe(true);
    expect(name.length).toBeLessThanOrEqual(41);
    expect(name).not.toContain("--");
  });

  test("An invalid base is refused", async () => {
    const h = await setup();
    const result = await h.service.create(newChange("Add_Login"), "user");
    expect(codeOf(result)).toBe("invalid-change");
    if (result.ok) return;
    expect(result.error.details?.issues).toContainEqual(expect.objectContaining({ path: "name" }));
    expect(await h.service.listChanges(P1)).toEqual([]);
    expect(await h.service.boardVersion(P1)).toBe(0);
  });

  test("a unique conflict on insert is retried once", async () => {
    let failures = 1;
    const h = await setup({
      repos: (db) => {
        const repo = sqliteChangeRepositories(db);
        return {
          ...repo,
          insert: async (change, key) => {
            if (failures-- > 0) throw new Error("UNIQUE constraint failed: change.name");
            return repo.insert(change, key);
          },
        };
      },
    });
    expect((await create(h, "retried")).name).toBe("retried");
    expect(h.bus.published).toHaveLength(1);
  });

  test("concurrent creates with the same base get distinct names", async () => {
    const h = await setup();
    const results = await Promise.all([1, 2, 3].map(() => create(h, "same")));
    expect(results.map((c) => c.name).toSorted()).toEqual(["same", "same-2", "same-3"]);
  });
});

describe("Context package before Start", () => {
  test("Note added before Start is delivered", async () => {
    const h = await setup();
    const change = await create(h, "ctx");
    const amended = must(await h.service.appendContext(change.id, "Mind the cache.", "user"));
    expect(amended.context.notes).toEqual(["Mind the cache."]);
    expect(await kinds(h, change.id)).toEqual(["created", "context-amended"]);
    expect(h.eventTypes()).toEqual(["change.created", "change.step-recorded"]);
    must(await h.service.start(change.id, "user"));
    const context = h.inputs.inputs.filter((i) => i.key === `change:${change.id}:context`);
    expect(context).toHaveLength(1);
    const text = present(context[0], "the delivered input").text;
    expect(text).toContain("Summary of ctx");
    expect(text).toContain("docs/a.md");
    expect(text).toContain("Mind the cache.");
  });

  test("Notes given at creation", async () => {
    const h = await setup();
    const context = { summary: "Summary of ctx", references: [], notes: ["Keep the X header"] };
    const change = await create(h, "ctx", { context });
    must(await h.service.start(change.id, "user"));
    const input = h.inputs.inputs.find((i) => i.key === `change:${change.id}:context`);
    expect(present(input, "the context Input").text).toContain("Keep the X header");
  });

  test("Amending a started change is refused", async () => {
    const h = await setup();
    const change = await started(h, "ctx");
    expect(codeOf(await h.service.appendContext(change.id, "late", "user"))).toBe("change-started");
    expect(must(await h.service.get(change.id)).context).toEqual(change.context);
  });
});

describe("Pause and Resume", () => {
  test("Pause and resume", async () => {
    const h = await setup();
    const change = await started(h, "p");
    expect(must(await h.service.pause(change.id, "user")).state).toMatchObject({ paused: true });
    expect(must(await h.service.resume(change.id, "user")).state).toMatchObject({ paused: false });
    expect(h.eventTypes().slice(-2)).toEqual(["change.paused", "change.resumed"]);
    expect(h.sessions.interrupts).toEqual([]);
  });

  test("Pausing twice records once", async () => {
    const h = await setup();
    const change = await started(h, "p");
    must(await h.service.pause(change.id, "user"));
    const before = h.bus.published.length;
    must(await h.service.pause(change.id, "user"));
    expect((await kinds(h, change.id)).filter((k) => k === "paused")).toHaveLength(1);
    expect(h.bus.published).toHaveLength(before);
  });

  test("pausing a not-started change is refused", async () => {
    const h = await setup();
    const change = await create(h, "p");
    expect(codeOf(await h.service.pause(change.id, "user"))).toBe("not-started");
  });
});

describe("Interrupt", () => {
  test("Interrupt keeps the phase", async () => {
    const h = await setup();
    const change = await started(h, "i");
    await moveTo(h, change.id, "build");
    const after = must(await h.service.interrupt(change.id, "user"));
    expect(h.sessions.interrupts).toEqual([change.id]);
    expect(phaseOf(after)).toEqual({ phaseId: "build", kind: "build", iteration: 1 });
    expect((await kinds(h, change.id)).at(-1)).toBe("interrupted");
    expect(h.eventTypes().at(-1)).toBe("change.interrupted");
  });

  test("interrupt without a main session is refused before the port", async () => {
    const h = await setup();
    const change = await create(h, "i");
    h.sessions.failNext();
    must(await h.service.start(change.id, "user"));
    expect(codeOf(await h.service.interrupt(change.id, "user"))).toBe("no-main-session");
    expect(h.sessions.interrupts).toEqual([]);
  });
});

describe("Abandon", () => {
  test("Abandoned name stays taken", async () => {
    const h = await setup();
    const first = await create(h, "add-login");
    must(await h.service.abandon(first.id, "user"));
    expect((await create(h, "add-login")).name).toBe("add-login-2");
  });

  test("Dependent of an abandoned change", async () => {
    const h = await setup();
    const a = await create(h, "a");
    const b = await create(h, "b", { dependsOn: [a.id] });
    must(await h.service.abandon(a.id, "user"));
    const row = await rowOf(h, b.id);
    expect(row.status).toEqual({
      status: "blocked",
      reasons: [{ code: "dependency-abandoned", changeId: a.id }],
    });
  });

  test("abandoning a started change closes its main session after commit", async () => {
    const h = await setup();
    const change = await started(h, "x");
    const session = await h.service.mainSession(change.id);
    const closed = must(await h.service.abandon(change.id, "user"));
    expect(closed.state).toMatchObject({ stage: "closed", outcome: { kind: "abandoned" } });
    expect(h.sessions.closed).toEqual([present(session, "the main session")]);
    expect(codeOf(await h.service.abandon(change.id, "user"))).toBe("change-closed");
    expect(h.closing.calls).toEqual([{ kind: "abandoned", projectId: P1, changeId: change.id }]);
  });

  test("Abandon closes the successor", async () => {
    const h = await setup();
    const change = await started(h, "x");
    h.sessions.end(change.id);
    const successor = must(await h.sessions.replaceEnded(change.id)).session;
    must(await h.service.abandon(change.id, "user"));
    expect(h.sessions.closed).toEqual([successor]);
  });

  test("Abandon during a merge", async () => {
    const h = await setup();
    const change = await started(h, "x");
    const atShip = await moveTo(h, change.id, "ship");
    h.closing.setAnswer("merge-in-progress");
    const before = await snapshot(h);
    expect(codeOf(await h.service.abandon(change.id, "user"))).toBe("merge-in-progress");
    expect(must(await h.service.get(change.id))).toEqual(atShip);
    expect(await snapshot(h)).toEqual(before);
    expect(h.sessions.closed).toEqual([]);
  });
});

describe("Priority", () => {
  test("changing the priority records a row and an event; equal changes nothing", async () => {
    const h = await setup();
    const change = await create(h, "x");
    expect(must(await h.service.setPriority(change.id, "urgent", "user")).priority).toBe("urgent");
    must(await h.service.setPriority(change.id, "urgent", "user"));
    expect(await kinds(h, change.id)).toEqual(["created", "priority-changed"]);
    expect(h.eventTypes()).toEqual(["change.created", "change.priority-changed"]);
  });
});

describe("Dependencies", () => {
  test("A dependency cycle is refused", async () => {
    const h = await setup();
    const c = await create(h, "c");
    const b = await create(h, "b", { dependsOn: [c.id] });
    const a = await create(h, "a", { dependsOn: [b.id] });
    const result = await h.service.setDependencies(c.id, [a.id], "user");
    expect(codeOf(result)).toBe("dependency-cycle");
    if (!result.ok) expect(result.error.details?.cycle).toEqual([c.id, a.id, b.id]);
    expect(must(await h.service.get(c.id)).dependsOn).toEqual([]);
  });

  test("Self dependency is a cycle", async () => {
    const h = await setup();
    const a = await create(h, "a");
    expect(codeOf(await h.service.setDependencies(a.id, [a.id], "user"))).toBe("dependency-cycle");
  });

  test("an unknown dependency is refused", async () => {
    const h = await setup();
    const a = await create(h, "a");
    const result = await h.service.setDependencies(a.id, [idOf("change", "nope")], "user");
    expect(codeOf(result)).toBe("dependency-not-found");
  });

  test("setting dependencies records a row and an event", async () => {
    const h = await setup();
    const a = await create(h, "a");
    const b = await create(h, "b");
    expect(must(await h.service.setDependencies(b.id, [a.id], "user")).dependsOn).toEqual([a.id]);
    expect(await kinds(h, b.id)).toEqual(["created", "dependencies-changed"]);
    expect(h.bus.published.at(-1)).toMatchObject({
      type: "change.dependencies-changed",
      payload: { changeId: b.id, dependsOn: [a.id] },
    });
  });
});

/** Every stored row of the changes tables, the board versions included. */
async function snapshot(h: Harness) {
  const db = h.store.db;
  return {
    changes: await db.selectFrom("change").selectAll().orderBy("id").execute(),
    deps: await db.selectFrom("change_dependency").selectAll().orderBy("change_id").execute(),
    steps: await db.selectFrom("change_step").selectAll().orderBy("change_id").execute(),
    board: await db.selectFrom("change_board").selectAll().execute(),
    events: h.bus.published.length,
  };
}

/** One change in every state the refusals need. */
async function refusalFixture(h: Harness) {
  h.projects.set(P2, { dependencyBlock: "start", planGate: "always" });
  h.flows.setPin(P2, PIN_V2);
  const draft = await create(h, "draft");
  const running = await started(h, "running");
  const paused = await started(h, "paused");
  must(await h.service.pause(paused.id, "user"));
  const closed = await create(h, "closed");
  must(await h.service.abandon(closed.id, "user"));
  const atShip = await started(h, "at-ship");
  await moveTo(h, atShip.id, "ship");
  h.sessions.failNext();
  const noSession = await started(h, "no-session");
  const blocker = await create(h, "blocker", { projectId: P2 });
  const blocked = await create(h, "blocked", { projectId: P2, dependsOn: [blocker.id] });
  const waiting = await started(h, "waiting", { dependsOn: [draft.id] });
  await moveTo(h, waiting.id, "plan");
  h.gates.approve(waiting.id, "plan", 1);
  expect(codeOf(await h.service.nextPhase(waiting.id, "agent"))).toBe("phase-incomplete");
  h.deltas.add(running.id);
  return { draft, running, paused, closed, atShip, noSession, blocked, waiting };
}

type Fixture = Awaited<ReturnType<typeof refusalFixture>>;

type Refusal = Parameters<typeof codeOf>[0];
const REFUSALS: readonly [string, string, (h: Harness, f: Fixture) => Promise<Refusal>][] = [
  ["create invalid", "invalid-change", (h) => h.service.create(newChange("Bad_Name"), "user")],
  [
    "create unknown dependency",
    "dependency-not-found",
    (h) => h.service.create(newChange("x", { dependsOn: ["change-404"] }), "user"),
  ],
  [
    "create follow-up missing",
    "follow-up-not-found",
    (h) => h.service.create(newChange("x", { followUpOf: "change-404" }), "user"),
  ],
  [
    "create follow-up open",
    "follow-up-not-closed",
    (h, f) => h.service.create(newChange("x", { followUpOf: f.draft.id }), "user"),
  ],
  ["unknown change", "change-not-found", (h) => h.service.pause(idOf("change", "nope"), "user")],
  ["amend started", "change-started", (h, f) => h.service.appendContext(f.running.id, "n", "user")],
  ["amend closed", "change-closed", (h, f) => h.service.appendContext(f.closed.id, "n", "user")],
  ["start by agent", "actor-not-allowed", (h, f) => h.service.start(f.draft.id, "agent")],
  ["start started", "change-started", (h, f) => h.service.start(f.running.id, "user")],
  ["start blocked", "dependencies-not-merged", (h, f) => h.service.start(f.blocked.id, "user")],
  ["pause not started", "not-started", (h, f) => h.service.pause(f.draft.id, "user")],
  ["resume closed", "change-closed", (h, f) => h.service.resume(f.closed.id, "user")],
  [
    "interrupt no session",
    "no-main-session",
    (h, f) => h.service.interrupt(f.noSession.id, "user"),
  ],
  [
    "interrupt port down",
    "session-unavailable",
    (h, f) => {
      h.sessions.failNext();
      return h.service.interrupt(f.running.id, "user");
    },
  ],
  ["abandon closed", "change-closed", (h, f) => h.service.abandon(f.closed.id, "user")],
  ["priority closed", "change-closed", (h, f) => h.service.setPriority(f.closed.id, "low", "user")],
  [
    "dependency cycle",
    "dependency-cycle",
    (h, f) => h.service.setDependencies(f.draft.id, [f.draft.id], "user"),
  ],
  [
    "dependency unknown",
    "dependency-not-found",
    (h, f) => h.service.setDependencies(f.draft.id, [idOf("change", "nope")], "user"),
  ],
  ["next paused", "change-paused", (h, f) => h.service.nextPhase(f.paused.id, "agent")],
  ["next last phase", "last-phase", (h, f) => h.service.nextPhase(f.atShip.id, "agent")],
  [
    "gate-only refusal writes nothing",
    "phase-incomplete",
    (h, f) => h.service.nextPhase(f.running.id, "agent"),
  ],
  [
    "repeated dependency refusal",
    "phase-incomplete",
    (h, f) => h.service.nextPhase(f.waiting.id, "agent"),
  ],
  [
    "return forward",
    "invalid-return-target",
    (h, f) => h.service.returnToPhase(f.running.id, { phaseId: "ship", reason: "r" }, "agent"),
  ],
  [
    "return empty reason",
    "invalid-change",
    (h, f) => h.service.returnToPhase(f.atShip.id, { phaseId: "plan", reason: " " }, "agent"),
  ],
  ["merge outside ship", "not-in-ship-phase", (h, f) => h.service.recordMerge(f.running.id, "abc")],
  ["merge without gate", "phase-incomplete", (h, f) => h.service.recordMerge(f.atShip.id, "abc")],
  ["ensure not started", "not-started", (h, f) => h.service.ensureMainSession(f.draft.id)],
  [
    "replace no session",
    "no-main-session",
    (h, f) => h.service.replaceMainSession(f.noSession.id, "user"),
  ],
  [
    "replace port down",
    "session-unavailable",
    (h, f) => {
      h.sessions.failNext();
      return h.service.replaceMainSession(f.running.id, "user");
    },
  ],
];

describe("refusal table", () => {
  for (const [label, code, run] of REFUSALS) {
    test(`${label}: ${code} leaves rows, board version and events unchanged`, async () => {
      const h = await setup();
      const f = await refusalFixture(h);
      const before = await snapshot(h);
      const result = await run(h, f);
      expect(codeOf(result)).toBe(code);
      expect(await snapshot(h)).toEqual(before);
    });
  }

  test("a first dependency refusal writes one dependency-wait row, a bump and one event", async () => {
    const h = await setup();
    const blocker = await create(h, "blocker");
    const change = await started(h, "x", { dependsOn: [blocker.id] });
    await moveTo(h, change.id, "plan");
    const board = await h.service.boardVersion(P1);
    const events = h.bus.published.length;
    const result = await h.service.nextPhase(change.id, "agent");
    expect(codeOf(result)).toBe("phase-incomplete");
    expect((await kinds(h, change.id)).filter((k) => k === "dependency-wait")).toHaveLength(1);
    expect(await h.service.boardVersion(P1)).toBe(board + 1);
    expect(h.bus.published.slice(events)).toMatchObject([
      {
        type: "change.step-recorded",
        payload: { changeId: change.id, step: "dependency-wait" },
      },
    ]);
  });
});

describe("failures and tracing", () => {
  test("a failing MainSessions.open is logged without the context summary", async () => {
    const h = await setup();
    const change = await create(h, "secret", {
      context: { summary: "TOP-SECRET-SUMMARY", references: ["ref-x"] },
    });
    h.sessions.failNext();
    must(await h.service.start(change.id, "user"));
    expect(h.logger.logs.some((l) => l.level === "warn" || l.level === "error")).toBe(true);
    expect(JSON.stringify(h.logger.logs)).not.toContain("TOP-SECRET-SUMMARY");
  });

  test("Rollback publishes nothing", async () => {
    const h = await setup();
    const change = await create(h, "x");
    const before = await snapshot(h);
    attachProjectors(h.store.db, [
      {
        name: "failing",
        project: async () => {
          throw new Error("projector failed");
        },
      },
    ]);
    await expect(h.service.setPriority(change.id, "high", "user")).rejects.toThrow(
      "projector failed",
    );
    expect(await snapshot(h)).toEqual(before);
  });

  test("Refused command is traced", async () => {
    const h = await setup();
    const change = await started(h, "x");
    h.deltas.add(change.id);
    expect(codeOf(await h.service.nextPhase(change.id, "agent"))).toBe("phase-incomplete");
    const span = h.tracer.spans.findLast((s) => s.name === "changes.nextPhase");
    expect(span?.attributes).toMatchObject({
      "change.id": change.id,
      "project.id": P1,
      "error.code": "phase-incomplete",
    });
  });

  test("a refused append is traced with project.id", async () => {
    const h = await setup();
    const change = await started(h, "ctx-span");
    expect(codeOf(await h.service.appendContext(change.id, "late", "user"))).toBe("change-started");
    const span = h.tracer.spans.findLast((s) => s.name === "changes.appendContext");
    expect(span?.attributes).toMatchObject({
      "change.id": change.id,
      "project.id": P1,
      "error.code": "change-started",
    });
  });

  test("a read runs in its own span", async () => {
    const h = await setup();
    await h.service.listChanges(P1);
    expect(h.tracer.spans.at(-1)).toEqual({
      name: "changes.listChanges",
      attributes: { "project.id": P1 },
    });
  });
});

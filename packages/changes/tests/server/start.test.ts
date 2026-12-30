import { afterEach, describe, expect, test } from "bun:test";
import { idOf, ok, type ChangeId } from "@livespec/contracts";
import { migrateToLatest, openStore, storeMigrations } from "@livespec/store";
import { changesMigrations } from "../../src/store/index.ts";
import { createChangesService } from "../../src/server/changes-service.ts";
import {
  P1,
  P2,
  PIN_V2,
  codeOf,
  create,
  must,
  present,
  rowOf,
  setupChanges,
  started,
  type Db,
  type Harness,
} from "./test-support.ts";

let current: Harness | undefined;
const setup = async (options?: Parameters<typeof setupChanges>[0]) =>
  (current = await setupChanges(options));
afterEach(() => current?.dispose());

const sessionOf = (h: Harness, id: ChangeId) => h.service.mainSession(id);
const reasonsOf = async (h: Harness, id: ChangeId) => (await rowOf(h, id)).status;

describe("Start pins the workflow pack", () => {
  test("Start pins the current pack version", async () => {
    const h = await setup();
    const change = await create(h, "x");
    const result = must(await h.service.start(change.id, "user"));
    expect(result.state).toMatchObject({
      stage: "started",
      pin: PIN_V2,
      phase: { phaseId: "define", kind: "specify", iteration: 1 },
    });
    expect(h.eventTypes()).toEqual([
      "change.created",
      "change.started",
      "change.phase-entered",
      "change.step-recorded",
    ]);
    expect((await h.service.timeline(change.id)).map((s) => s.kind)).toEqual([
      "created",
      "started",
      "phase-entered",
      "session-opened",
    ]);
  });

  test("Only the user starts a change", async () => {
    const h = await setup();
    const change = await create(h, "x");
    expect(codeOf(await h.service.start(change.id, "agent"))).toBe("actor-not-allowed");
    expect(must(await h.service.get(change.id)).state.stage).toBe("not-started");
  });

  test("Dependencies block Start", async () => {
    const h = await setup({ rules: { dependencyBlock: "start", planGate: "always" } });
    const dep = await create(h, "dep");
    const change = await create(h, "x", { dependsOn: [dep.id] });
    const result = await h.service.start(change.id, "user");
    expect(codeOf(result)).toBe("dependencies-not-merged");
    if (!result.ok) expect(result.error.details?.dependencies).toEqual([dep.id]);
    expect(must(await h.service.get(change.id)).state.stage).toBe("not-started");
  });

  test("Build block lets the change start", async () => {
    const h = await setup();
    const dep = await create(h, "dep");
    const change = await create(h, "x", { dependsOn: [dep.id] });
    const result = must(await h.service.start(change.id, "user"));
    expect(result.state).toMatchObject({ stage: "started", phase: { phaseId: "define" } });
  });

  test("a pin resolution failure is returned unchanged and stores nothing", async () => {
    const h = await setup();
    const change = await create(h, "x", { projectId: P2 });
    expect(codeOf(await h.service.start(change.id, "user"))).toBe("pack-not-installed");
    expect(must(await h.service.get(change.id)).state.stage).toBe("not-started");
    expect(await h.service.boardVersion(P2)).toBe(1);
  });

  test("a pinned version missing from the flows is pack-not-installed", async () => {
    const h = await setup();
    h.flows.setPin(P2, { packId: "gone", versionId: "v-gone", number: 1 });
    const change = await create(h, "x", { projectId: P2 });
    expect(codeOf(await h.service.start(change.id, "user"))).toBe("pack-not-installed");
  });

  test("Restart keeps the changes", async () => {
    const h = await setup();
    const change = await started(h, "x");
    const timeline = await h.service.timeline(change.id);
    const board = await h.service.boardVersion(P1);
    const reopened = openStore<Db>(h.store.path);
    try {
      await migrateToLatest(reopened, [storeMigrations, changesMigrations]);
      const service = createChangesService({ ...h.deps, db: reopened });
      const read = must(await service.get(change.id));
      expect(read).toEqual(must(await h.service.get(change.id)));
      expect(read.state).toMatchObject({ pin: PIN_V2, phase: { phaseId: "define", iteration: 1 } });
      expect(await service.timeline(change.id)).toEqual(timeline);
      expect(await service.boardVersion(P1)).toBe(board);
    } finally {
      await reopened.destroy();
    }
  });
});

describe("Main session", () => {
  test("Start opens the session and delivers the package", async () => {
    const h = await setup();
    const change = await create(h, "x");
    must(await h.service.start(change.id, "user"));
    const session = await sessionOf(h, change.id);
    expect(session).toBe(idOf("session", "main-session-1"));
    expect(h.sessions.opened).toEqual([{ projectId: P1, changeId: change.id }]);
    expect(must(await h.service.get(change.id)).state).toMatchObject({ mainSessionOpened: true });
    const sessionId = present(session, "the main session");
    expect(h.inputs.inputs).toMatchObject([
      { projectId: P1, sessionId, key: `change:${change.id}:context` },
      {
        projectId: P1,
        sessionId,
        key: `change:${change.id}:phase:define:1`,
        text: "phase:define:1",
      },
    ]);
    expect(h.inputs.inputs.map((i) => i.trigger)).toEqual([undefined, undefined]);
    expect(h.inputs.inputs.map((i) => i.class)).toEqual([undefined, undefined]);
  });

  test("A failed session open is retried", async () => {
    const h = await setup();
    const change = await create(h, "x");
    h.sessions.failNext();
    const afterStart = must(await h.service.start(change.id, "user"));
    expect(afterStart.state).toMatchObject({ stage: "started" });
    expect((await reasonsOf(h, change.id)).reasons).toContainEqual({
      code: "main-session-missing",
    });
    expect(h.inputs.inputs).toEqual([]);
    must(await h.service.ensureMainSession(change.id));
    expect(await sessionOf(h, change.id)).toBeDefined();
    expect(h.inputs.inputs.map((i) => i.key)).toEqual([
      `change:${change.id}:context`,
      `change:${change.id}:phase:define:1`,
    ]);
  });

  test("A failed first phase entry is retried", async () => {
    const h = await setup();
    const change = await create(h, "x");
    h.phaseEntries.failNext();
    must(await h.service.start(change.id, "user"));
    const context = `change:${change.id}:context`;
    expect(h.inputs.inputs.map((i) => i.key)).toEqual([context]);
    must(await h.service.ensureMainSession(change.id));
    const session = present(await sessionOf(h, change.id), "the main session");
    expect(h.inputs.inputs.map((i) => [i.sessionId, i.key])).toEqual([
      [session, context],
      [session, `change:${change.id}:phase:define:1`],
    ]);
  });

  test("A throwing context enqueue keeps Start committed and is retried", async () => {
    const h = await setup();
    const change = await create(h, "x");
    const enqueue = h.inputs.enqueue.bind(h.inputs);
    h.inputs.enqueue = async () => {
      throw new Error("pool gone");
    };
    const afterStart = must(await h.service.start(change.id, "user"));
    expect(afterStart.state).toMatchObject({ stage: "started" });
    expect(h.logger.logs.filter((l) => l.level === "warn").map((l) => l.fields)).toContainEqual(
      expect.objectContaining({ call: "InputSink.enqueue", code: "enqueue-threw" }),
    );
    h.inputs.enqueue = enqueue;
    must(await h.service.ensureMainSession(change.id));
    expect(h.inputs.inputs.filter((i) => i.key === `change:${change.id}:context`)).toHaveLength(1);
    expect(h.inputs.inputs.map((i) => i.key)).toEqual([
      `change:${change.id}:context`,
      `change:${change.id}:phase:define:1`,
    ]);
  });

  test("Retry after the change moved delivers the current phase", async () => {
    const h = await setup();
    const change = await create(h, "x");
    h.sessions.failNext();
    must(await h.service.start(change.id, "user"));
    h.gates.approve(change.id, "define", 1);
    must(await h.service.nextPhase(change.id, "agent"));
    must(await h.service.ensureMainSession(change.id));
    const planKey = `change:${change.id}:phase:plan:1`;
    expect(h.inputs.inputs.map((i) => i.key)).toEqual([`change:${change.id}:context`, planKey]);
    expect(h.inputs.inputs[1]?.trigger).toEqual({ kind: "phase", id: planKey });
  });

  test("ensureMainSession twice enqueues one Input", async () => {
    const h = await setup();
    const change = await create(h, "x");
    h.sessions.failNext();
    must(await h.service.start(change.id, "user"));
    must(await h.service.ensureMainSession(change.id));
    const board = await h.service.boardVersion(P1);
    const events = h.bus.published.length;
    must(await h.service.ensureMainSession(change.id));
    expect(h.inputs.inputs).toHaveLength(2);
    expect(h.sessions.opened).toHaveLength(1);
    expect(await h.service.boardVersion(P1)).toBe(board);
    expect(h.bus.published).toHaveLength(events);
  });

  test("ensureMainSession codes", async () => {
    const h = await setup();
    const draft = await create(h, "draft");
    expect(codeOf(await h.service.ensureMainSession(draft.id))).toBe("not-started");
    must(await h.service.abandon(draft.id, "user"));
    expect(codeOf(await h.service.ensureMainSession(draft.id))).toBe("change-closed");
    expect(codeOf(await h.service.ensureMainSession(idOf("change", "nope")))).toBe(
      "change-not-found",
    );
    const change = await create(h, "x");
    h.sessions.failNext();
    must(await h.service.start(change.id, "user"));
    h.sessions.failNext();
    expect(codeOf(await h.service.ensureMainSession(change.id))).toBe("session-unavailable");
    expect(await sessionOf(h, change.id)).toBeUndefined();
  });

  test("New main session", async () => {
    const h = await setup();
    const change = await started(h, "x");
    h.inputs.read(idOf("session", "main-session-1"));
    must(await h.service.replaceMainSession(change.id, "user"));
    const next = idOf("session", "main-session-2");
    expect(await sessionOf(h, change.id)).toBe(next);
    expect(h.sessions.replaced).toEqual([change.id]);
    expect(h.inputs.inputs.filter((i) => i.sessionId === next).map((i) => i.key)).toEqual([
      `change:${change.id}:context:${next}`,
      `change:${change.id}:phase:define:1:${next}`,
    ]);
    expect(h.incoming.handedOver).toContain(change.id);
    expect((await h.service.timeline(change.id)).at(-1)?.kind).toBe("session-replaced");
    expect(h.bus.published.at(-1)).toMatchObject({
      type: "change.session-replaced",
      payload: { changeId: change.id, sessionId: next },
    });
  });

  test("a replacement that took over nothing records no row", async () => {
    const h = await setup();
    const change = await started(h, "x");
    h.sessions.replace = async () =>
      ok({ session: idOf("session", "main-session-1"), replaced: false });
    const published = h.bus.published.length;
    must(await h.service.replaceMainSession(change.id, "user"));
    const kinds = (await h.service.timeline(change.id)).map((s) => s.kind);
    expect(kinds).not.toContain("session-replaced");
    expect(h.bus.published).toHaveLength(published);
  });

  test("Successor is briefed once", async () => {
    const h = await setup();
    const change = await started(h, "x");
    h.inputs.read(idOf("session", "main-session-1"));
    must(await h.service.replaceMainSession(change.id, "user"));
    must(await h.service.ensureMainSession(change.id));
    must(await h.service.ensureMainSession(change.id));
    const next = idOf("session", "main-session-2");
    expect(h.inputs.inputs.slice(2)).toMatchObject([
      { sessionId: next, key: `change:${change.id}:context:${next}`, class: "signal" },
      { sessionId: next, key: `change:${change.id}:phase:define:1:${next}`, class: "signal" },
    ]);
    expect(h.inputs.inputs).toHaveLength(4);
  });

  test("Successor of a successor", async () => {
    const h = await setup();
    const change = await started(h, "x");
    h.inputs.read(idOf("session", "main-session-1"));
    must(await h.service.replaceMainSession(change.id, "user"));
    must(await h.service.replaceMainSession(change.id, "user"));
    expect(await sessionOf(h, change.id)).toBe(idOf("session", "main-session-3"));
    expect(h.inputs.inputs).toHaveLength(4);
  });

  test("Unread briefing is not repeated", async () => {
    const h = await setup();
    const change = await started(h, "x");
    must(await h.service.replaceMainSession(change.id, "user"));
    expect(h.inputs.inputs.map((i) => i.key)).toEqual([
      `change:${change.id}:context`,
      `change:${change.id}:phase:define:1`,
    ]);
  });

  test("a briefing that fails leaves the replacement recorded", async () => {
    const h = await setup();
    const change = await started(h, "x");
    h.inputs.read(idOf("session", "main-session-1"));
    h.inputs.failNext();
    must(await h.service.replaceMainSession(change.id, "user"));
    expect((await h.service.timeline(change.id)).at(-1)?.kind).toBe("session-replaced");
    must(await h.service.ensureMainSession(change.id));
    expect(h.inputs.inputs).toHaveLength(4);
  });

  test("replacing without a main session is no-main-session", async () => {
    const h = await setup();
    const change = await create(h, "x");
    h.sessions.failNext();
    must(await h.service.start(change.id, "user"));
    expect(codeOf(await h.service.replaceMainSession(change.id, "user"))).toBe("no-main-session");
    expect(h.sessions.replaced).toEqual([]);
  });
});

describe("A change stored before the flag", () => {
  const storedState = async (
    h: Harness,
    id: ChangeId,
    edit: (s: Record<string, unknown>) => void,
  ) => {
    const row = await h.store.db
      .selectFrom("change")
      .select("state")
      .where("id", "=", id)
      .executeTakeFirstOrThrow();
    const state: Record<string, unknown> = JSON.parse(row.state);
    delete state.mainSessionOpened;
    edit(state);
    await h.store.db
      .updateTable("change")
      .set({ state: JSON.stringify(state) })
      .where("id", "=", id)
      .execute();
  };

  test("A change stored with a session id reads as opened", async () => {
    const h = await setup();
    const change = await started(h, "x");
    await storedState(h, change.id, (s) =>
      Object.assign(s, { mainSession: "s-1", sessionGeneration: 2 }),
    );
    expect(must(await h.service.get(change.id)).state).toMatchObject({ mainSessionOpened: true });
    must(await h.service.ensureMainSession(change.id));
    expect(h.sessions.opened).toHaveLength(1);
  });

  test("a change stored without a session id reads as not opened", async () => {
    const h = await setup();
    const change = await started(h, "x");
    await storedState(h, change.id, (s) => Object.assign(s, { sessionGeneration: 1 }));
    const state = must(await h.service.get(change.id)).state;
    expect(state).toMatchObject({ mainSessionOpened: false });
    expect(state).not.toHaveProperty("sessionGeneration");
  });
});

describe("Briefings of one change", () => {
  /** A change whose first main session has read its briefing. */
  async function readBriefing(h: Harness) {
    const change = await started(h, "x");
    h.inputs.read(idOf("session", "main-session-1"));
    return change;
  }

  /** Holds the next enqueue, which a briefing asks for after `given`, until `release`. */
  function holdNextEnqueue(h: Harness) {
    const enqueue = h.inputs.enqueue.bind(h.inputs);
    const reached = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    h.inputs.enqueue = async (req) => {
      h.inputs.enqueue = enqueue;
      reached.resolve();
      await released.promise;
      return enqueue(req);
    };
    return { reached: reached.promise, release: () => released.resolve() };
  }

  /** Lets every promise that can settle without outside work settle. */
  const settled = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

  const sentAfterStart = (h: Harness) => h.inputs.inputs.slice(2).map((i) => i.key);

  test("a second briefing waits for the running one", async () => {
    const h = await setup();
    const change = await readBriefing(h);
    const held = holdNextEnqueue(h);
    const first = h.service.replaceMainSession(change.id, "user");
    await held.reached;
    const second = h.service.replaceMainSession(change.id, "user");
    await settled();
    held.release();
    must(await first);
    must(await second);
    const s2 = idOf("session", "main-session-2");
    expect(sentAfterStart(h)).toEqual([
      `change:${change.id}:context:${s2}`,
      `change:${change.id}:phase:define:1:${s2}`,
    ]);
  });

  test("a waiting briefing gives the entry of the phase the change is in by then", async () => {
    const h = await setup();
    const change = await readBriefing(h);
    const held = holdNextEnqueue(h);
    const first = h.service.replaceMainSession(change.id, "user");
    await held.reached;
    const second = h.service.ensureMainSession(change.id);
    await settled();
    h.gates.approve(change.id, "define", 1);
    h.inputs.failNext();
    must(await h.service.nextPhase(change.id, "agent"));
    held.release();
    await first;
    await second;
    const s2 = idOf("session", "main-session-2");
    expect(sentAfterStart(h)).toEqual([
      `change:${change.id}:context:${s2}`,
      `change:${change.id}:phase:define:1:${s2}`,
      `change:${change.id}:phase:plan:1`,
    ]);
  });
});

describe("Incoming findings", () => {
  const finding = (changeId: ChangeId) => ({
    findingId: "finding-1",
    title: "Missing guard",
    severity: "major",
    location: "src/a.ts:3",
    evidence: "no null check",
    fix: "add the check",
    originChangeId: changeId,
    reason: "out of scope",
  });
  const contextOf = (h: Harness, id: ChangeId) =>
    h.inputs.inputs.find((i) => i.key === `change:${id}:context`)?.text ?? "";

  test("Incoming findings are delivered at Start", async () => {
    const h = await setup();
    const change = await create(h, "x");
    h.incoming.set(change.id, [finding(change.id)]);
    must(await h.service.start(change.id, "user"));
    const text = contextOf(h, change.id);
    expect(text).toContain("## Incoming findings");
    expect(text.slice(text.indexOf("## Incoming findings"))).toContain("Missing guard");
    for (const part of ["major", "src/a.ts:3", "out of scope", "no null check", "add the check"]) {
      expect(text).toContain(part);
    }
    expect(text).toContain(String(change.id));
  });

  test("a change with none has no section", async () => {
    const h = await setup();
    const change = await create(h, "x");
    must(await h.service.start(change.id, "user"));
    expect(contextOf(h, change.id)).not.toContain("Incoming findings");
  });

  test("a failing hand-over does not fail a briefing that gave context and phase entry", async () => {
    const h = await setup();
    const change = await create(h, "x");
    h.incoming.handOver = async () => {
      throw new Error("reviews gone");
    };
    must(await h.service.start(change.id, "user"));
    must(await h.service.ensureMainSession(change.id));
    expect(contextOf(h, change.id)).toContain("# Change context");
    expect(h.logger.logs.filter((l) => l.level === "warn").map((l) => l.fields)).toContainEqual(
      expect.objectContaining({ call: "IncomingFindings.handOver", code: "hand-over-threw" }),
    );
  });

  test("a failing phase entry after the context still hands the incoming findings over", async () => {
    const h = await setup();
    const change = await create(h, "x");
    h.phaseEntries.failNext();
    must(await h.service.start(change.id, "user"));
    expect(h.incoming.handedOver).toEqual([change.id]);
    expect(h.inputs.inputs.map((i) => i.key)).toEqual([`change:${change.id}:context`]);
  });

  test("a failing incoming read keeps Start committed and is retried", async () => {
    const h = await setup();
    const change = await create(h, "x");
    const of = h.incoming.of.bind(h.incoming);
    h.incoming.of = async () => {
      throw new Error("reviews gone");
    };
    const afterStart = must(await h.service.start(change.id, "user"));
    expect(afterStart.state).toMatchObject({ stage: "started" });
    expect(h.logger.logs.filter((l) => l.level === "warn").map((l) => l.fields)).toContainEqual(
      expect.objectContaining({ call: "IncomingFindings.of", code: "incoming-threw" }),
    );
    h.incoming.of = of;
    must(await h.service.ensureMainSession(change.id));
    expect(h.inputs.inputs.map((i) => i.key)).toEqual([
      `change:${change.id}:context`,
      `change:${change.id}:phase:define:1`,
    ]);
  });

  test("ensureMainSession after a failed open delivers them", async () => {
    const h = await setup();
    const change = await create(h, "x");
    h.incoming.set(change.id, [finding(change.id)]);
    h.sessions.failNext();
    must(await h.service.start(change.id, "user"));
    must(await h.service.ensureMainSession(change.id));
    expect(contextOf(h, change.id)).toContain("## Incoming findings");
  });
});

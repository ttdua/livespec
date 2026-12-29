import { afterEach, describe, expect, test } from "bun:test";
import {
  idOf,
  type ChangeId,
  type DomainEvent,
  type ProjectId,
  type SessionId,
} from "@livespec/contracts";
import type { Scope } from "@livespec/di";
import { sqliteSessionRepository } from "@livespec/session-pool/server";
import { fakeItemSource } from "@livespec/references/testing";
import { file, skillMd } from "@livespec/skills/testing";
import {
  ChangesToken,
  DeciderListToken,
  EffectDispatcherToken,
  InputQueueToken,
  McpOriginToken,
  PacksToken,
  ProjectsToken,
  RequestsToken,
  SessionPoolToken,
  StoreToken,
  UserAnswersToken,
  type AppDatabase,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { inputSinkOf } from "../../../apps/web/src/lib/server/composition/changes-adapters.ts";
import { requestInputsOf } from "../../../apps/web/src/lib/server/composition/requests-adapters.ts";
import {
  createWorld,
  mainSessionOf,
  ScriptedAcpSessions,
  seedProject,
  startChange,
  systemOneAnswer,
  until,
  wireSessions,
  type SessionWorld,
} from "../support/sessions.ts";

/** Indexes `requirement/<changeId>` at version 1 when a change is created (gate evidence). */
const requirementSource = fakeItemSource<AppDatabase>("requirements", {
  "change.created": (e: DomainEvent) => [
    {
      op: "upsert",
      item: {
        kind: "requirement",
        id: e.type === "change.created" ? e.payload.changeId : "none",
        version: 1,
        title: "Per-IP cap",
        path: "",
        text: "",
        state: "open",
        open: true,
        updatedAt: new Date(0),
      },
    },
  ],
});

const ORIGIN = "http://127.0.0.1:4321";

let world: SessionWorld | undefined;
const apps: Scope[] = [];
let releaseAgent: (() => void) | undefined;
afterEach(async () => {
  releaseAgent?.();
  releaseAgent = undefined;
  for (const app of apps.splice(0)) await app.dispose().catch(() => undefined);
  await world?.dispose();
  world = undefined;
});

/** A flow with no gates and a change-iterations cap of 0, so the first counted return is over it. */
const LOOP_MANIFEST = `name: loop
phases:
${["define:specify", "plan:plan", "build:build"]
  .map((p) => {
    const [id, kind] = p.split(":");
    return `  - id: ${id}
    kind: ${kind}
    gate: self
    checks: []
    skills:
      main:
        required: [a]
        optional: []
    subagents: []
    fragments: {}`;
  })
  .join("\n")}
loops:
  change_iterations: 0
limits: {}
`;

/** Wired app with a counting decider whose transport always fails; one idle main session. */
async function setup(
  o: {
    loop?: boolean;
    breaksCache?: boolean;
    /** Runs before the change is started, so it sees every call of the start. */
    wired?: (app: Scope) => void;
    fetch?: (url: string, init: RequestInit) => Promise<Response>;
  } = {},
) {
  world = await createWorld();
  const port = new ScriptedAcpSessions();
  const calls = { count: 0 };
  const app = wireSessions(world, {
    agentSessions: port,
    extra: {
      env: { DECIDER_KEY: "key" },
      referenceSources: [requirementSource],
      systemOneTransport: {
        fetch:
          o.fetch ??
          (async () => {
            calls.count += 1;
            return new Response("{}", { status: 500 });
          }),
      },
    },
  });
  apps.push(app);
  o.wired?.(app);
  const { projectId } = await seedProject(world, app, {
    command: "agent-a",
    ...(o.breaksCache === undefined ? {} : { breaksCache: o.breaksCache }),
  });
  app.resolve(McpOriginToken).set(ORIGIN);
  if (o.loop === true) await useLoopPack(app, projectId);
  const changeId = await startChange(app, projectId);
  const session = await mainSessionOf(app, changeId);
  if (session === undefined) throw new Error("no main session stored");
  await until(() => port.delivered(session).length > 0, "context delivered", 2000);
  port.finishTurn(session);
  // Start also sends the first phase entry; it wakes the idle session for a second turn.
  await until(() => port.delivered(session).length > 1, "phase entry delivered", 2000);
  port.finishTurn(session);
  await until(
    async () => {
      const listed = await app.resolve(SessionPoolToken).listSessions({ changeId });
      return listed.find((s) => s.id === session)?.state === "idle";
    },
    "idle session",
    2000,
  );
  // Only now: the open decision of the session must not hit the failing transport.
  const added = await app.resolve(DeciderListToken).addEntry({
    id: "e1",
    url: "https://decider.example.test/v1",
    model: "m",
    keyEnv: "DECIDER_KEY",
    timeoutMs: 1000,
  });
  expect(added.ok).toBe(true);
  return { app, port, projectId, changeId, session, calls };
}

type EffortBody = {
  state: Record<string, unknown> & {
    workProfile: { phaseKind: string };
    timeline: { events: { tier?: unknown; type?: unknown; state?: unknown }[] };
  };
  questions: { effort: { type: string } };
};

const hasQuestion = (body: unknown, name: string): boolean =>
  typeof body === "object" && body !== null && "questions" in body
    ? typeof body.questions === "object" && body.questions !== null && name in body.questions
    : false;

const triggersOf = (app: Scope, session: SessionId) =>
  app
    .resolve(StoreToken)
    .selectFrom("session_effort_triggers")
    .select(["kind", "trigger_id"])
    .where("session_id", "=", session)
    .execute();

/** Whether every stored trigger with this id has an outcome; a settled id is never asked again. */
const settled = async (app: Scope, triggerId: string) => {
  const rows = await app
    .resolve(StoreToken)
    .selectFrom("session_effort_triggers")
    .select("outcome")
    .where("trigger_id", "=", triggerId)
    .execute();
  return rows.length > 0 && rows.every((r) => r.outcome !== null);
};

/** Effort requests (decisions) made for one trigger id; the transport itself retries a failure. */
const decisionsFor = async (app: Scope, triggerId: string) =>
  (
    await app
      .resolve(StoreToken)
      .selectFrom("decider_decision_triggers")
      .select("decision_id")
      .where("trigger_id", "=", triggerId)
      .execute()
  ).length;

describe("milestones through the session pool", () => {
  test("Phase entry reaches the pool as a milestone", async () => {
    const order: string[] = [];
    const { app, port, changeId, session } = await setup({
      fetch: async () => {
        order.push("effort request");
        return systemOneAnswer({ model: "unused", effortProbabilities: [0.15, 0.85, 0], risk: 0 });
      },
    });
    const before = await triggersOf(app, session);
    expect(before).toEqual([]);
    const deliver = port.deliver.bind(port);
    port.deliver = (s, input) => {
      order.push(`delivery to ${s}`);
      return deliver(s, input);
    };
    const moved = await app.resolve(ChangesToken).nextPhase(changeId, "user");
    if (!moved.ok) throw new Error(moved.error.code);
    expect(await triggersOf(app, session)).toEqual([
      { kind: "phase", trigger_id: `change:${changeId}:phase:plan:1` },
    ]);
    await until(() => settled(app, `change:${changeId}:phase:plan:1`), "trigger settled");
    await until(() => order.includes(`delivery to ${session}`), "phase entry delivered");
    expect(order).toEqual(["effort request", `delivery to ${session}`]);
    expect(await decisionsFor(app, `change:${changeId}:phase:plan:1`)).toBe(1);
  }, 20_000);

  test("phase milestone request carries the launch brief", async () => {
    const bodies: unknown[] = [];
    const { app, port, changeId, session, calls } = await setup({
      loop: true,
      fetch: async (_url, init) => {
        calls.count += 1;
        bodies.push(JSON.parse(typeof init.body === "string" ? init.body : "{}"));
        return new Response("{}", { status: 500 });
      },
    });
    const moved = await app.resolve(ChangesToken).nextPhase(changeId, "user");
    if (!moved.ok) throw new Error(moved.error.code);
    await until(() => port.delivered(session).length > 2, "plan entry delivered", 2000);
    port.finishTurn(session);
    await until(() => settled(app, `change:${changeId}:phase:plan:1`), "plan settled");
    const second = await app.resolve(ChangesToken).nextPhase(changeId, "user");
    if (!second.ok) throw new Error(second.error.code);
    await until(() => settled(app, `change:${changeId}:phase:build:1`), "build settled");
    const row = await app
      .resolve(StoreToken)
      .selectFrom("sessions")
      .select(["brief", "model_id", "effort"])
      .where("id", "=", session)
      .executeTakeFirstOrThrow();
    const decided = await app
      .resolve(StoreToken)
      .selectFrom("decider_decisions")
      .select("tier")
      .where("session_id", "=", session)
      .where("kind", "=", "session")
      .executeTakeFirstOrThrow();
    const used = JSON.parse(decided.tier ?? "{}") as { used?: string; requested?: string };
    const brief: unknown = row.brief === null ? null : JSON.parse(row.brief);
    const asked = bodies.filter((b) => hasQuestion(b, "effort"));
    const last = asked.at(-1) as EffortBody;
    expect(last.state["work"]).toEqual(brief);
    expect(last.state.workProfile.phaseKind).toBe("build");
    expect(last.state.timeline.events[0]).toMatchObject({
      type: "decided",
      creation: true,
      level: row.effort,
    });
    expect(used.used ?? used.requested).toBeDefined();
    expect(last.state.timeline.events[0]?.tier).toBe(used.used ?? used.requested);
    expect("currentEffort" in last.state).toBe(false);
    expect(last.questions.effort.type).toBe("score");
  }, 30_000);

  test("Repeated phase entry asks once", async () => {
    const { app, changeId, session, projectId, calls } = await setup();
    const sink = inputSinkOf(app.resolve(InputQueueToken), () => app.resolve(SessionPoolToken));
    const req = {
      projectId,
      sessionId: session,
      key: `change:${changeId}:phase:plan:1`,
      text: "phase entry",
      trigger: { kind: "phase", id: `change:${changeId}:phase:plan:1` },
    } as const;
    for (let i = 0; i < 2; i++) {
      const sent = await sink.enqueue(req);
      expect(sent.ok).toBe(true);
    }
    expect(await triggersOf(app, session)).toHaveLength(1);
    await until(() => calls.count > 0, "decider call");
    await until(() => settled(app, req.key), "triggers settled");
    expect(await decisionsFor(app, req.key)).toBe(1);
    const inputs = await app.resolve(InputQueueToken).list({ sessionId: session });
    expect(inputs.filter((i) => i.idempotencyKey === req.key)).toHaveLength(1);
  }, 20_000);

  test("Input without a trigger keeps the queue path", async () => {
    const enqueued: (string | undefined)[] = [];
    const { app, changeId, session } = await setup({
      wired: (scope) => {
        const pool = scope.resolve(SessionPoolToken);
        const enqueue = pool.enqueue.bind(pool);
        pool.enqueue = (s, input, trigger, options) => {
          enqueued.push(input.idempotencyKey);
          return enqueue(s, input, trigger, options);
        };
      },
    });
    const inputs = await app.resolve(InputQueueToken).list({ sessionId: session });
    expect(inputs.map((i) => i.idempotencyKey)).toContain(`change:${changeId}:context`);
    expect(await triggersOf(app, session)).toEqual([]);
    expect(enqueued).toEqual([]);
    const moved = await app.resolve(ChangesToken).nextPhase(changeId, "user");
    if (!moved.ok) throw new Error(moved.error.code);
    expect(enqueued).toEqual([`change:${changeId}:phase:plan:1`]);
  }, 20_000);

  test("Gate answer reaches the pool as a milestone", async () => {
    const { app, changeId, session, projectId } = await setup();
    await approveDefineGate({ app, projectId, changeId, session });
    await app.resolve(EffectDispatcherToken).runDue();
    expect((await triggersOf(app, session)).map((t) => t.kind)).toEqual(["gate"]);
  }, 20_000);

  test("an answer effect finishes while the agent never takes the delivery", async () => {
    const { app, port, projectId, changeId, session } = await setup({ breaksCache: true });
    const turn = await app
      .resolve(SessionPoolToken)
      .enqueue(session, { projectId, class: "instruction", text: "go", idempotencyKey: "go" });
    if (!turn.ok) throw new Error(turn.error.code);
    await until(() => port.delivered(session).some((d) => d.text === "go"), "running turn", 2000);
    const agent = Promise.withResolvers<void>();
    releaseAgent = () => agent.resolve();
    let held = 0;
    const deliver = port.deliver.bind(port);
    port.deliver = async (s, input) => {
      held += 1;
      await agent.promise;
      return deliver(s, input);
    };
    await approveDefineGate({ app, projectId, changeId, session });
    await app.resolve(EffectDispatcherToken).runDue();
    const effects = await app
      .resolve(StoreToken)
      .selectFrom("store_effects")
      .select("state")
      .where("kind", "=", "requests.input")
      .execute();
    expect(effects).toEqual([{ state: "done" }]);
    await until(() => held > 0, "delivery held by the agent", 2000);
    // timeout: same composed setup as the neighbouring milestone tests
  }, 20_000);

  test("Stuck answer reaches the pool as a milestone", async () => {
    const { app, changeId, session } = await setup({ loop: true });
    const changes = app.resolve(ChangesToken);
    for (const phase of ["plan", "build"]) {
      const moved = await changes.nextPhase(changeId, "user");
      if (!moved.ok) throw new Error(`${phase}: ${moved.error.code}`);
    }
    const returned = await changes.returnToPhase(
      changeId,
      { phaseId: "define", reason: "the spec is wrong" },
      "user",
    );
    if (!returned.ok) throw new Error(returned.error.code);
    if (returned.value.kind !== "stuck-raised") throw new Error(returned.value.kind);
    const requests = app.resolve(RequestsToken);
    const view = await requests.get(returned.value.requestId);
    if (!view.ok) throw new Error(view.error.code);
    const answered = await app.resolve(UserAnswersToken).answer(returned.value.requestId, {
      optionId: "continue",
      contentVersion: view.value.contentVersion,
    });
    expect(answered.ok).toBe(true);
    await app.resolve(EffectDispatcherToken).runDue();
    const rows = await triggersOf(app, session);
    expect(rows.filter((t) => t.kind === "answer")).toHaveLength(1);
  }, 30_000);

  test("a replayed effect stores a trigger lost after its Input", async () => {
    const { app, changeId, session, projectId } = await setup({ loop: true });
    const changes = app.resolve(ChangesToken);
    for (const phase of ["plan", "build"]) {
      const moved = await changes.nextPhase(changeId, "user");
      if (!moved.ok) throw new Error(`${phase}: ${moved.error.code}`);
    }
    const returned = await changes.returnToPhase(
      changeId,
      { phaseId: "define", reason: "the spec is wrong" },
      "user",
    );
    if (!returned.ok) throw new Error(returned.error.code);
    if (returned.value.kind !== "stuck-raised") throw new Error(returned.value.kind);
    const id = returned.value.requestId;
    const key = `request:${id}:answer`;
    const queue = app.resolve(InputQueueToken);
    const stored = await queue.enqueue({
      projectId,
      sessionId: session,
      class: "answer",
      text: "Chose: Continue",
      idempotencyKey: key,
    });
    if (!stored.ok) throw new Error(stored.error.code);
    const view = await app.resolve(RequestsToken).get(id);
    if (!view.ok) throw new Error(view.error.code);
    const answered = await app
      .resolve(UserAnswersToken)
      .answer(id, { optionId: "continue", contentVersion: view.value.contentVersion });
    expect(answered.ok).toBe(true);
    await app.resolve(EffectDispatcherToken).runDue();
    const inputs = await queue.list({ sessionId: session });
    expect(inputs.filter((i) => i.idempotencyKey === key)).toHaveLength(1);
    const rows = await triggersOf(app, session);
    expect(rows.filter((t) => t.trigger_id === key)).toEqual([{ kind: "answer", trigger_id: key }]);
    // timeout: same composed setup as the neighbouring milestone tests
  }, 30_000);

  test("Pool refusal is the port's failure", async () => {
    const { app, projectId } = await setup();
    const inputs = requestInputsOf(app.resolve(InputQueueToken), () =>
      app.resolve(SessionPoolToken),
    );
    const refused = await inputs.enqueue({
      projectId,
      sessionId: idOf("session", "s-x"),
      class: "answer",
      key: "k",
      text: "t",
      trigger: { kind: "gate", id: "g" },
    });
    expect(!refused.ok && refused.error.code).toBe("session-not-found");
  }, 20_000);

  test("Risk found in a chat raises the effort and its removal lowers it", async () => {
    const bodies: unknown[] = [];
    let risk = 0.05;
    const { app, port, projectId, session } = await setup({
      fetch: async (_url, init) => {
        bodies.push(JSON.parse(typeof init.body === "string" ? init.body : "{}"));
        return systemOneAnswer({ model: "unused", effortProbabilities: [0.15, 0.85, 0], risk });
      },
    });
    const effortAfterChat = async (id: string, text: string) => {
      const before = port.delivered(session).length;
      const input = { projectId, class: "instruction", text, idempotencyKey: id } as const;
      const sent = await app
        .resolve(SessionPoolToken)
        .enqueue(session, input, { kind: "chat", id });
      if (!sent.ok) throw new Error(sent.error.code);
      await until(() => port.delivered(session).length > before, `${id} delivered`);
      // A chat batch is decided at the step boundary, so the turn has to end first.
      port.finishTurn(session);
      await until(() => settled(app, id), `${id} settled`);
      const row = await app
        .resolve(StoreToken)
        .selectFrom("sessions")
        .select("effort")
        .where("id", "=", session)
        .executeTakeFirstOrThrow();
      return row.effort;
    };

    expect(await effortAfterChat("chat:1", "keep going")).toBe("medium");
    risk = 0.9;
    expect(await effortAfterChat("chat:2", "this turned out to touch authentication")).toBe("high");
    risk = 0.05;
    expect(await effortAfterChat("chat:3", "leave authentication out")).toBe("medium");
    expect(bodies).toHaveLength(3);
    expect(bodies.every((b) => hasQuestion(b, "risk:security"))).toBe(true);
  });

  test("Repeated tool failures show in the next re-decision", async () => {
    const bodies: unknown[] = [];
    const { app, port, projectId, changeId, session } = await setup({
      fetch: async (_url, init) => {
        bodies.push(JSON.parse(typeof init.body === "string" ? init.body : "{}"));
        return systemOneAnswer({
          model: "unused",
          effortProbabilities: [0.15, 0.85, 0],
          risk: 0.05,
        });
      },
    });
    const send = async (id: string, trigger?: { kind: "chat"; id: string }) => {
      const before = port.delivered(session).length;
      const input = { projectId, class: "instruction", text: "go on", idempotencyKey: id } as const;
      const sent = await app.resolve(SessionPoolToken).enqueue(session, input, trigger);
      if (!sent.ok) throw new Error(sent.error.code);
      await until(() => port.delivered(session).length > before, `${id} delivered`);
    };

    await send("work");
    const stateIs = (state: string) => async () => {
      const listed = await app.resolve(SessionPoolToken).listSessions({ changeId });
      return listed.find((s) => s.id === session)?.state === state;
    };
    await until(stateIs("running"), "work turn running");
    const name = "cat /etc/secret-path";
    for (let i = 0; i < 3; i++) {
      port.emit(session, { kind: "tool-call", name, status: "started" });
      port.emit(session, { kind: "tool-call", name, status: "failed" });
    }
    port.emit(session, { kind: "message", text: "OUTPUT-MARKER Still stuck." });
    port.finishTurn(session);
    // A chat sent while these updates are still queued is decided in the middle of the turn.
    await until(stateIs("idle"), "work turn ended");
    await send("chat:1", { kind: "chat", id: "chat:1" });
    port.finishTurn(session);
    await until(() => settled(app, "chat:1"), "chat:1 settled");

    const last = bodies.filter((b) => hasQuestion(b, "effort")).at(-1) as EffortBody;
    const turn = last.state.timeline.events.find(
      (e) => e.type === "turn" && e.state === "completed",
    );
    expect(turn).toMatchObject({ toolCalls: 3, failedToolCalls: 3 });
    expect(turn).not.toHaveProperty("text");
    const sentOut = JSON.stringify(bodies);
    expect(sentOut).not.toContain("secret-path");
    expect(sentOut).not.toContain("OUTPUT-MARKER");
    expect(sentOut).not.toContain("Still stuck");
  });
});

/** Opens the Define gate of the change, asked by `session`, and approves it as the user. */
async function approveDefineGate(o: {
  app: Scope;
  projectId: ProjectId;
  changeId: ChangeId;
  session: SessionId;
}): Promise<void> {
  const change = await o.app.resolve(ChangesToken).get(o.changeId);
  if (!change.ok || change.value.state.stage !== "started") throw new Error("not started");
  const { phaseId, kind, iteration } = change.value.state.phase;
  const requests = o.app.resolve(RequestsToken);
  const gate = await requests.open({
    projectId: o.projectId,
    kind: "define-gate",
    subject: { kind: "change", changeId: o.changeId },
    origin: { phaseId, phaseKind: kind, iteration },
    asker: o.session,
    content: {
      ask: "Approve the spec?",
      whyNow: "Define is done",
      evidence: [
        { kind: "change", id: o.changeId, version: change.value.version },
        { kind: "requirement", id: o.changeId, version: 1 },
      ],
      ifNotAnswered: { blocking: true, onLater: "the change waits" },
    },
  });
  if (!gate.ok) throw new Error(gate.error.code);
  const view = await requests.get(gate.value.id);
  if (!view.ok) throw new Error(view.error.code);
  const answered = await o.app.resolve(UserAnswersToken).answer(gate.value.id, {
    optionId: "approve",
    contentVersion: view.value.contentVersion,
  });
  expect(answered.ok).toBe(true);
}

async function useLoopPack(app: Scope, projectId: ProjectId): Promise<void> {
  const installed = await app.resolve(PacksToken).install({
    source: { kind: "git", url: "https://example.test/loop.git", ref: "main" },
    snapshot: {
      revision: "r1",
      files: [file("manifest.yaml", LOOP_MANIFEST), file("skills/a/SKILL.md", skillMd("a"))],
    },
  });
  if (!installed.ok) throw new Error(installed.error.code);
  const project = await app.resolve(ProjectsToken).get(projectId);
  if (!project.ok) throw new Error(project.error.code);
  const switched = await app
    .resolve(ProjectsToken)
    .changeSettings(projectId, project.value.settings.version, { workflowPack: "loop" });
  if (!switched.ok) throw new Error(switched.error.code);
}

describe("inputSinkOf", () => {
  const sinkOf = (app: Scope) =>
    inputSinkOf(app.resolve(InputQueueToken), () => app.resolve(SessionPoolToken));

  /** A main session stored as the successor, as a replacement cut before its takeover leaves it. */
  async function storeSuccessor(app: Scope, from: SessionId): Promise<SessionId> {
    const repo = sqliteSessionRepository(app.resolve(StoreToken));
    const record = await repo.find(from);
    if (record === undefined) throw new Error("no stored session");
    const id = idOf("session", "successor");
    await repo.insert({ ...record, id, generation: 2, createdAt: new Date() });
    return id;
  }

  test("given answers for the plain and the suffixed key", async () => {
    const { app, port, projectId, changeId, session } = await setup();
    const sink = sinkOf(app);
    const enqueue = async (sessionId: SessionId, key: string) => {
      const sent = await sink.enqueue({ projectId, sessionId, key, text: key, class: "signal" });
      expect(sent.ok).toBe(true);
    };
    const given = (key: string) => sink.given({ changeId, key });
    await enqueue(session, "read:plain");
    await enqueue(session, `read:suffixed:${session}`);
    await until(
      async () => {
        port.finishTurn(session);
        const unread = await app
          .resolve(InputQueueToken)
          .list({ sessionId: session }, { states: ["queued", "delivered"] });
        return unread.length === 0;
      },
      "inputs read",
      2000,
    );
    releaseAgent = port.holdDeliveries();
    await enqueue(session, "unread:plain");
    await enqueue(session, `unread:suffixed:${session}`);
    const keys = ["read:plain", "read:suffixed", "unread:plain", "unread:suffixed", "nobody"];
    expect(await Promise.all(keys.map(given))).toEqual(["held", "held", "held", "held", "none"]);
    const successor = await storeSuccessor(app, session);
    expect(await Promise.all(keys.map(given))).toEqual([
      "earlier",
      "earlier",
      "held",
      "held",
      "none",
    ]);
    await enqueue(successor, `read:plain:${successor}`);
    expect(await given("read:plain")).toBe("held");
  });

  test("an enqueue with a trigger does not wait for the delivery", async () => {
    const { app, port, projectId, session } = await setup();
    releaseAgent = port.holdDeliveries();
    const asked = Promise.withResolvers<void>();
    const deliver = port.deliver.bind(port);
    port.deliver = (s, input) => {
      asked.resolve();
      return deliver(s, input);
    };
    // A delivery that hangs holds the session's chain.
    const hung = await sinkOf(app).enqueue({
      projectId,
      sessionId: session,
      key: "go",
      text: "go",
    });
    expect(hung.ok).toBe(true);
    await asked.promise;
    const key = "change:c:phase:plan:1";
    const sent = await sinkOf(app).enqueue({
      projectId,
      sessionId: session,
      key,
      text: "entry",
      trigger: { kind: "phase", id: key },
    });
    expect(sent.ok).toBe(true);
  });
});

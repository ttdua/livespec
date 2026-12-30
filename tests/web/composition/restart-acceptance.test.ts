import { afterEach, describe, expect, test } from "bun:test";
import {
  domainError,
  err,
  type ChangeId,
  type ProjectId,
  type RequestId,
  type RequestKind,
  type SessionId,
} from "@livespec/contracts";
import type { Scope } from "@livespec/di";
import {
  EffectDispatcherToken,
  InputQueueToken,
  McpOriginToken,
  RepoWorkspaceToken,
  RequestsToken,
  StoreToken,
  UserAnswersToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { startEffects } from "../../../apps/web/src/lib/server/composition/wire.ts";
import {
  ScriptedAcpSessions,
  seedProject,
  sessionStartOf,
  startChange,
  until,
} from "../support/sessions.ts";
import { requirementSource } from "./support/requirement-source.ts";
import {
  holderOf,
  ORIGIN,
  restartHarness,
  sessionsOf,
  stateOf,
  unresumable,
} from "./support/restarts.ts";

const harness = restartHarness();
const { wire, stop } = harness;
afterEach(() => harness.cleanUp());

const EXTRA = { referenceSources: [requirementSource] };

const AGENTS = [
  { agent: "an agent that resumes", resumes: true },
  { agent: "an agent whose resume fails", resumes: false },
];

const CONTEXT = "# Change context\n\nCap per IP";
const CONTINUE = "The app restarted while you were working. Continue your task.";
const handoffText = (from: SessionId) =>
  `You continue the work of session ${from}, which was replaced. Its unread Inputs were moved to you.`;

/** The app after the restart, once its effects have run and its start step has ended. */
async function restart(resumes: boolean) {
  const port = resumes ? new ScriptedAcpSessions() : unresumable();
  const app = wire(port, EXTRA);
  await startEffects(app);
  app.resolve(McpOriginToken).set(ORIGIN);
  await sessionStartOf(app);
  return { app, port };
}

const inputsOf = (app: Scope, sessionId: SessionId) =>
  app.resolve(InputQueueToken).list({ sessionId });

const unreadOf = (app: Scope, sessionId: SessionId) =>
  app.resolve(InputQueueToken).list({ sessionId }, { states: ["queued", "delivered"] });

const textOf = async (app: Scope, sessionId: SessionId, keyPart: string) => {
  const found = (await inputsOf(app, sessionId)).find((i) => i.idempotencyKey.includes(keyPart));
  if (found === undefined) throw new Error(`no Input ${keyPart}`);
  return found.text;
};

/** The texts the agent of `s` got from this app, once it has read every Input stored for it. */
async function received(app: Scope, port: ScriptedAcpSessions, changeId: ChangeId, s: SessionId) {
  await until(async () => {
    const state = await stateOf(app, changeId, s);
    if (state === "running") port.finishTurn(s);
    return state === "idle" && (await unreadOf(app, s)).length === 0;
  }, "every Input read");
  return port.delivered(s).map((d) => d.text);
}

/** One main session has not ended, it holds the role, and no other one keeps an unread Input. */
async function onlyMainSession(app: Scope, changeId: ChangeId): Promise<SessionId> {
  const holder = await holderOf(app, changeId);
  const mains = (await sessionsOf(app, changeId)).filter((s) => s.role === "main");
  const open = mains.filter((s) => s.state !== "closed" && s.state !== "failed");
  expect(open.map((s) => s.id)).toEqual([holder]);
  for (const other of mains.filter((s) => s.id !== holder)) {
    expect(await unreadOf(app, other.id)).toEqual([]);
  }
  return holder;
}

async function enqueue(app: Scope, projectId: ProjectId, sessionId: SessionId, text: string) {
  const queued = await app.resolve(InputQueueToken).enqueue({
    projectId,
    sessionId,
    class: "instruction",
    text,
    idempotencyKey: `test:${text}`,
  });
  if (!queued.ok) throw new Error(queued.error.code);
}

const stateOfInput = async (app: Scope, sessionId: SessionId, text: string) =>
  (await inputsOf(app, sessionId)).find((i) => i.text === text)?.state;

/** A turn of `s1`, stored as `running`, that has read the Input `go` and has not ended. */
async function runningTurn(app: Scope, projectId: ProjectId, changeId: ChangeId, s1: SessionId) {
  await enqueue(app, projectId, s1, "go");
  await until(async () => (await stateOfInput(app, s1, "go")) === "read", "turn reads go");
  await until(async () => (await stateOf(app, changeId, s1)) === "running", "turn stored");
}

describe.each(AGENTS)("a restart right after the Start commit, $agent", ({ resumes }) => {
  test("the start step opens one main session and briefs it once", async () => {
    await harness.create();
    const first = wire(new ScriptedAcpSessions(), EXTRA);
    const { projectId } = await seedProject(harness.world(), first);
    // The commit is in the store and its effect, opening the session, never ran.
    first.resolve(RepoWorkspaceToken).openChange = async () =>
      err(domainError("not-found", "scripted: stopped here"));
    const changeId = await startChange(first, projectId);
    expect(await sessionsOf(first, changeId)).toEqual([]);
    await stop(first);

    const { app, port } = await restart(resumes);

    const s1 = await onlyMainSession(app, changeId);
    expect(await received(app, port, changeId, s1)).toEqual([
      CONTEXT,
      await textOf(app, s1, `change:${changeId}:phase:define:1`),
    ]);
  });
});

describe.each(AGENTS)("a restart while the main session starts, $agent", ({ resumes }) => {
  test("its successor receives each Input once", async () => {
    await harness.create();
    const held = new ScriptedAcpSessions();
    held.holdStarts();
    const first = wire(held, EXTRA);
    const { projectId } = await seedProject(harness.world(), first);
    first.resolve(McpOriginToken).set(ORIGIN);
    const changeId = await startChange(first, projectId);
    const s1 = await holderOf(first, changeId);
    await until(() => held.isStarting(s1), "held start");
    const entry = await textOf(first, s1, ":phase:");
    await stop(first);

    const { app, port } = await restart(resumes);

    const s2 = await onlyMainSession(app, changeId);
    expect(s2).not.toBe(s1);
    expect(await received(app, port, changeId, s2)).toEqual([CONTEXT, entry, handoffText(s1)]);
  });
});

describe.each(AGENTS)("a restart with an unread Input, $agent", ({ resumes }) => {
  test("the current session receives each unread Input once", async () => {
    const { app: first, port: before, projectId, changeId, s1 } = await harness.briefed(EXTRA);
    const entry = await textOf(first, s1, ":phase:");
    await runningTurn(first, projectId, changeId, s1);
    await enqueue(first, projectId, s1, "steered, unread");
    await until(
      async () => (await stateOfInput(first, s1, "steered, unread")) === "delivered",
      "steered",
    );
    // The last Input is committed and its delivery never happens.
    before.deliver = async () => err(domainError("unavailable", "scripted: stopped here"));
    await enqueue(first, projectId, s1, "still queued");
    expect(await stateOfInput(first, s1, "still queued")).toBe("queued");
    await stop(first);

    const { app, port } = await restart(resumes);

    const current = await onlyMainSession(app, changeId);
    expect(current === s1).toBe(resumes);
    const unread = ["steered, unread", "still queued"];
    expect(await received(app, port, changeId, current)).toEqual(
      resumes ? unread : [...unread, handoffText(s1), CONTEXT, entry],
    );
  });
});

describe.each(AGENTS)("a restart during a turn, $agent", ({ resumes }) => {
  test("what the turn had read is not sent again and the work goes on", async () => {
    const { app: first, projectId, changeId, s1 } = await harness.briefed(EXTRA);
    const entry = await textOf(first, s1, ":phase:");
    await runningTurn(first, projectId, changeId, s1);
    await stop(first);

    const { app, port } = await restart(resumes);

    const current = await onlyMainSession(app, changeId);
    expect(current === s1).toBe(resumes);
    expect(await received(app, port, changeId, current)).toEqual(
      resumes ? [CONTINUE] : [handoffText(s1), CONTEXT, entry],
    );
  });
});

/** A briefed main session that has asked the user; the app is still running. */
async function asked(kind: Extract<RequestKind, "question" | "define-gate">) {
  const started = await harness.briefed(EXTRA);
  const { app, projectId, changeId, s1 } = started;
  const question = {
    options: [
      { id: "socket", label: "Socket", consequence: "uses the socket", recommended: true },
      { id: "port", label: "Port", consequence: "uses the port", recommended: false },
    ],
  };
  const opened = await app.resolve(RequestsToken).open({
    projectId,
    kind,
    subject: { kind: "change", changeId },
    origin: { phaseId: "define", phaseKind: "specify", iteration: 1 },
    asker: s1,
    content: {
      ask: "Go on?",
      whyNow: "Define needs the user",
      evidence: [
        { kind: "change", id: changeId, version: 1 },
        { kind: "requirement", id: changeId, version: 1 },
      ],
      ...(kind === "question" ? question : {}),
      ifNotAnswered: { blocking: true, onLater: "the change waits" },
    },
  });
  if (!opened.ok) throw new Error(opened.error.code);
  const entry = await textOf(app, s1, ":phase:");
  return { ...started, entry, requestId: opened.value.id };
}

async function requestOf(app: Scope, id: RequestId) {
  const view = await app.resolve(RequestsToken).get(id);
  if (!view.ok) throw new Error(view.error.code);
  return view.value;
}

async function answer(app: Scope, id: RequestId, optionId: string) {
  const { contentVersion } = await requestOf(app, id);
  return app.resolve(UserAnswersToken).answer(id, { optionId, contentVersion });
}

/** The answer Inputs stored for any main session of the change. */
async function answersOf(app: Scope, changeId: ChangeId) {
  const lists = await Promise.all(
    (await sessionsOf(app, changeId)).map((s) => inputsOf(app, s.id)),
  );
  return lists.flat().filter((i) => i.class === "answer");
}

/** What a session that was idle at the stop receives after the restart, before anything else. */
const briefingAfter = (resumes: boolean, s1: SessionId, entry: string) =>
  resumes ? [] : [handoffText(s1), CONTEXT, entry];

describe.each(AGENTS)("a restart with a request that waits, $agent", ({ resumes }) => {
  test.each([
    { waiting: "an open question", kind: "question", optionId: "socket", text: "Chose: Socket" },
    {
      waiting: "an open Define gate",
      kind: "define-gate",
      optionId: "approve",
      text: "Chose: Approve",
    },
  ] as const)("$waiting stays open and its answer arrives once", async (request) => {
    const { app: first, changeId, s1, entry, requestId } = await asked(request.kind);
    await stop(first);

    const { app, port } = await restart(resumes);

    const current = await onlyMainSession(app, changeId);
    expect(current === s1).toBe(resumes);
    const briefing = briefingAfter(resumes, s1, entry);
    expect(await received(app, port, changeId, current)).toEqual(briefing);
    expect((await requestOf(app, requestId)).state.stage).toBe("open");

    expect((await answer(app, requestId, request.optionId)).ok).toBe(true);
    await app.resolve(EffectDispatcherToken).wake();

    expect(await received(app, port, changeId, current)).toEqual([...briefing, request.text]);
    expect(await answersOf(app, changeId)).toHaveLength(1);
    const again = await answer(app, requestId, request.optionId);
    expect(!again.ok && again.error.code).toBe("request-closed");
  });
});

describe.each(AGENTS)("a restart after the answer and before its effect, $agent", ({ resumes }) => {
  test("the current session receives the answer once", async () => {
    const { app: first, changeId, s1, entry, requestId } = await asked("question");
    // This app never starts its effects dispatcher, so the effect of the answer stays pending.
    expect((await answer(first, requestId, "socket")).ok).toBe(true);
    const pending = await first
      .resolve(StoreToken)
      .selectFrom("store_effects")
      .select("state")
      .where("kind", "=", "requests.input")
      .execute();
    expect(pending).toEqual([{ state: "pending" }]);
    expect(await answersOf(first, changeId)).toEqual([]);
    expect(await stateOf(first, changeId, s1)).toBe("idle");
    await stop(first);

    const { app, port } = await restart(resumes);

    const current = await onlyMainSession(app, changeId);
    expect(current === s1).toBe(resumes);
    expect(await received(app, port, changeId, current)).toEqual(
      resumes ? ["Chose: Socket"] : ["Chose: Socket", handoffText(s1), CONTEXT, entry],
    );
    expect(await answersOf(app, changeId)).toHaveLength(1);
    expect((await requestOf(app, requestId)).state.stage).toBe("answered");
  });
});

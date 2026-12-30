import { afterEach, describe, expect, spyOn, test } from "bun:test";
import {
  err,
  domainError,
  idOf,
  ok,
  type LogFields,
  type Logger,
  type ProjectId,
  type SessionId,
  type ShapingId,
} from "@livespec/contracts";
import { InMemoryEventBus, InMemoryForge, ManualClock } from "@livespec/contracts/fakes";
import type { Scope } from "@livespec/di";
import type { ProjectService } from "@livespec/projects";
import { formatChip } from "@livespec/references";
import { sqliteSessionRepository } from "@livespec/session-pool/server";
import { manualTimers, type ManualTimers } from "@livespec/session-pool/testing";
import type { ShapingSource } from "@livespec/shapings";
import {
  AppSettingsToken,
  DeciderListToken,
  EventBusToken,
  InputQueueToken,
  McpOriginToken,
  OrchestratorToken,
  ProjectsToken,
  SessionPoolToken,
  ShapingSessionsToken,
  ShapingsToken,
  StoreToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import type { AppAdapters } from "../../../apps/web/src/lib/server/composition/wire.ts";
import { shapingSessionsStartOf } from "../../../apps/web/src/lib/server/composition/wire-shaping-sessions.ts";
import {
  createWorld,
  openShaping,
  ScriptedAcpSessions,
  seedChange,
  seedProject,
  shapingSessionsOf,
  sessionStartOf,
  until,
  wireSessions,
  type SessionWorld,
} from "../support/sessions.ts";
import { answerReview } from "./support/app-setup.ts";

const ORIGIN = "http://127.0.0.1:4321";
const briefFor = (issue: number) => ({
  decisions: ["cap it"],
  changes: [{ base: "per-ip-cap", intent: "Cap", scope: "api", outOfScope: "ui", covers: [issue] }],
});

let world: SessionWorld | undefined;
const apps: Scope[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.dispose().catch(() => undefined);
  await world?.dispose();
  world = undefined;
});

type Line = { msg: string; fields: LogFields | undefined };
function recordingLogger(errors: Line[]): Logger {
  const logger: Logger = {
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: (msg, fields) => void errors.push({ msg, fields }),
    child: () => logger,
  };
  return logger;
}

/** `get` calls from number `failAfter` on fail as `failure` says; a gate delays every call. */
type Knobs = {
  calls: number;
  failAfter: number;
  failure: "not-found" | "throw";
  gate: Promise<void> | undefined;
};
const newKnobs = (): Knobs => ({
  calls: 0,
  failAfter: Number.POSITIVE_INFINITY,
  failure: "not-found",
  gate: undefined,
});

type SetupOptions = {
  port?: ScriptedAcpSessions;
  logs?: Line[];
  knobs?: Knobs;
  projectForge?: AppAdapters["projectForge"];
  clock?: ManualClock;
  timers?: ManualTimers;
};

async function setup(opts: SetupOptions = {}) {
  world ??= await createWorld();
  const port = opts.port ?? new ScriptedAcpSessions();
  const knobs = opts.knobs ?? newKnobs();
  const bus = new InMemoryEventBus();
  const app = wireSessions(world, {
    agentSessions: port,
    bus,
    extra: {
      ...(opts.projectForge === undefined ? {} : { projectForge: opts.projectForge }),
      ...(opts.logs === undefined ? {} : { logger: recordingLogger(opts.logs) }),
      ...(opts.clock === undefined ? {} : { clock: opts.clock }),
      ...(opts.timers === undefined ? {} : { shapingSessionTimers: opts.timers }),
      wrapProjects: (s: ProjectService): ProjectService => ({
        ...s,
        get: async (id) => {
          knobs.calls += 1;
          await knobs.gate;
          if (knobs.calls <= knobs.failAfter) return s.get(id);
          if (knobs.failure === "throw") throw new Error("boom");
          return err(domainError("project-not-found", "gone"));
        },
      }),
    },
  });
  apps.push(app);
  return { app, port, bus, knobs, world };
}

async function seeded(opts: Parameters<typeof setup>[0] = {}) {
  const s = await setup(opts);
  const { projectId } = await seedProject(s.world, s.app, { command: "claude-agent-acp" });
  s.app.resolve(McpOriginToken).set(ORIGIN);
  return { ...s, projectId };
}

const shapingRolesOf = async (app: Scope, id: ShapingId) =>
  (await shapingSessionsOf(app, id)).filter((s) => s.role === "shaping");

/** The session's id once the scripted adapter has launched it. */
async function launched(app: Scope, port: ScriptedAcpSessions, id: ShapingId) {
  await until(async () => (await shapingSessionsOf(app, id)).length >= 1, "session");
  const [first] = await shapingSessionsOf(app, id);
  if (first === undefined) throw new Error("no session");
  await until(() => port.requestOf(first.id) !== undefined, "session launched");
  return first.id;
}

const inputsOf = (app: Scope, sessionId: SessionId) =>
  app.resolve(InputQueueToken).list({ sessionId });

const replySource = {
  kind: "message",
  messageId: "m-9",
  version: "1",
  content: "drop the CLI part",
} as const;
const issueSource = (number: number, content: string) =>
  ({ kind: "issue", number, version: "v1", title: `Issue ${number}`, content }) as const;

async function addSources(app: Scope, id: ShapingId, sources: readonly ShapingSource[]) {
  const added = await app.resolve(ShapingsToken).addSources(id, sources, "user");
  if (!added.ok) throw new Error(added.error.code);
}

/** An active Shaping whose session has received its context. */
async function runningShaping(s: Awaited<ReturnType<typeof seeded>>) {
  const id = await openShaping(s.app, s.projectId);
  const session = await launched(s.app, s.port, id);
  await until(
    async () => (await inputsOf(s.app, session)).some((i) => i.state === "read"),
    "context read",
  );
  return { id, session };
}

async function decliner(app: Scope, id: ShapingId) {
  const declined = await app.resolve(ShapingsToken).decline(id, "no", "user");
  if (!declined.ok) throw new Error(declined.error.code);
}

/** An active Shaping whose session's agent exited, so that its replacement is waiting. */
async function waitingShaping(logs?: Line[]) {
  const clock = new ManualClock(new Date("2026-12-20T10:00:00Z"));
  const timers = manualTimers();
  const s = await seeded({ clock, timers, ...(logs === undefined ? {} : { logs }) });
  const id = await openShaping(s.app, s.projectId);
  const first = await launched(s.app, s.port, id);
  s.port.emit(first, { kind: "exited", code: 1 });
  await until(() => timers.pending() === 1, "waiting replacement");
  const pass = (ms: number): void => {
    clock.advance(ms);
    timers.tick(ms);
  };
  return { ...s, id, timers, pass };
}

/** The waiting replacement is gone, and its delay passing opens and logs nothing. */
async function expectCancelled(s: Awaited<ReturnType<typeof waitingShaping>>, logs: Line[]) {
  await until(() => s.timers.pending() === 0, "cancelled");
  s.pass(10_000);
  // Runs after the handler's close in the Shaping's serial chain, so that one has logged by now.
  await s.app.resolve(ShapingSessionsToken).close(s.id);
  expect(await shapingRolesOf(s.app, s.id)).toHaveLength(1);
  expect(logs).toEqual([]);
}

describe("Shaping sessions composition", () => {
  test("activating a Shaping opens its session", async () => {
    const payloads: string[] = [];
    const s = await setup({});
    world = s.world;
    // The decider records its requests; its failure leaves the policy in charge.
    const extraApp = wireSessions(s.world, {
      agentSessions: s.port,
      extra: {
        env: { DECIDER_KEY: "key" },
        systemOneTransport: {
          fetch: async (_url, init) => {
            payloads.push(typeof init.body === "string" ? init.body : "");
            return new Response("{}", { status: 500 });
          },
        },
      },
    });
    apps.push(extraApp);
    await s.app.dispose();
    apps.splice(apps.indexOf(s.app), 1);
    const { projectId } = await seedProject(s.world, extraApp, { command: "claude-agent-acp" });
    extraApp.resolve(McpOriginToken).set(ORIGIN);
    await extraApp.resolve(DeciderListToken).addEntry({
      id: "e1",
      url: "https://decider.example.test/v1",
      model: "m",
      keyEnv: "DECIDER_KEY",
      timeoutMs: 1000,
    });
    const id = await openShaping(extraApp, projectId, { content: "Cap by IP", tags: ["backend"] });
    await until(async () => (await shapingSessionsOf(extraApp, id)).length === 1, "session");
    const [session] = await shapingSessionsOf(extraApp, id);
    if (session === undefined) throw new Error("no session");
    expect(session.role).toBe("shaping");
    await until(() => s.port.requestOf(session.id) !== undefined, "launched");
    expect(s.port.requestOf(session.id)?.cwd).toContain("ls_projects");
    await until(() => s.port.delivered(session.id).length > 0, "context delivered");
    expect(JSON.stringify(s.port.delivered(session.id)[0])).toContain("Cap by IP");
    await until(() => payloads.length > 0, "decider call");
    expect(payloads[0]).toContain("shaping");
    expect(payloads[0]).toContain("Cap by IP");
    expect(payloads[0]).toContain("backend");
  });

  test("queued Shaping gets its session on activation", async () => {
    const { app, projectId } = await seeded();
    const settings = app.resolve(AppSettingsToken);
    const current = await settings.get();
    const lowered = await settings.change(current.version, { limits: { shapingSessions: 1 } });
    if (!lowered.ok) throw new Error(lowered.error.code);
    const one = await openShaping(app, projectId, { title: "A", number: 1 });
    const two = await openShaping(app, projectId, { title: "B", number: 2 });
    await until(async () => (await shapingSessionsOf(app, one)).length === 1, "first session");
    expect(await shapingSessionsOf(app, two)).toHaveLength(0);
    await decliner(app, one);
    await until(async () => (await shapingSessionsOf(app, two)).length === 1, "second session");
  });

  test("added source reaches the running session", async () => {
    const s = await seeded();
    const { id, session } = await runningShaping(s);
    await addSources(s.app, id, [issueSource(14, "Cap per key")]);
    await until(() => s.port.delivered(session).length === 2, "source delivered");
    const [context, source, ...rest] = await inputsOf(s.app, session);
    expect(rest).toEqual([]);
    expect(context?.text).not.toContain("Cap per key");
    expect(source?.text).toContain("A source was added to this Shaping.");
    expect(source?.text).toContain("Cap per key");
  });

  test("source added to a queued Shaping waits", async () => {
    const { app, projectId } = await seeded();
    const settings = app.resolve(AppSettingsToken);
    const current = await settings.get();
    const lowered = await settings.change(current.version, { limits: { shapingSessions: 1 } });
    if (!lowered.ok) throw new Error(lowered.error.code);
    const active = await openShaping(app, projectId, { title: "A", number: 1 });
    const queued = await openShaping(app, projectId, { title: "B", number: 2 });
    const reads = spyOn(app.resolve(ShapingsToken), "sources");
    const readsOfQueued = () => reads.mock.calls.filter(([id]) => id === queued).length;
    await addSources(app, queued, [issueSource(14, "Cap per key")]);
    await until(() => readsOfQueued() === 1, "source read");
    // Ensures of one Shaping run in order: this one reads after the first has ended.
    await addSources(app, queued, [issueSource(15, "Other")]);
    await until(() => readsOfQueued() === 2, "first ensure ended");
    expect(await shapingSessionsOf(app, queued)).toHaveLength(0);
    await decliner(app, active);
    await until(async () => {
      const [first] = await shapingSessionsOf(app, queued);
      return first !== undefined && (await inputsOf(app, first.id)).length > 0;
    }, "context of the activated Shaping");
    const [session] = await shapingSessionsOf(app, queued);
    if (session === undefined) throw new Error("no session");
    const inputs = await inputsOf(app, session.id);
    expect(inputs).toHaveLength(1);
    expect(inputs[0]?.text).toContain("Cap per key");
  });

  test("Reply of the user is an instruction", async () => {
    const forge = new InMemoryForge({ marker: "<!-- m -->", clock: new ManualClock(new Date(0)) });
    const repo = { host: "github.com", owner: "acme", name: "api" };
    forge.addRepository({ repo, defaultBranch: "main", private: false });
    // The next number the forge gives out is then 12.
    forge.seedItem(repo, { number: 11, kind: "issue", title: "Other", state: "open" });
    const created = await forge.createIssue(repo, {
      title: "Per-IP cap",
      body: "Limit requests per IP",
    });
    expect(created.ok && created.value.number).toBe(12);
    const s = await seeded({ projectForge: { forProject: async () => ok({ forge, repo }) } });
    const { id, session } = await runningShaping(s);
    const queue = s.app.resolve(InputQueueToken);
    const context = await queue.acknowledgeNext(session, "on it");
    if (!context.ok) throw new Error(context.error.code);
    const chip = formatChip("#12 Per-IP cap", { kind: "issue", id: "12", version: 1 });
    const posted = await s.app.resolve(OrchestratorToken).postUserMessage({
      projectId: s.projectId,
      text: `drop the CLI part ${chip}`,
      thread: { kind: "shaping", id },
      key: "k1",
    });
    if (!posted.ok) throw new Error(posted.error.code);
    await until(
      async () => (await inputsOf(s.app, session)).filter((i) => i.state !== "queued").length === 3,
      "reply delivered",
    );
    const [, ...added] = await inputsOf(s.app, session);
    expect(added.map((i) => i.class)).toEqual(["instruction", "signal"]);
    const [reply, issue] = added;
    expect(reply?.text).toContain("drop the CLI part");
    expect(reply?.text).not.toContain("<data");
    expect(reply?.text).not.toContain("Per-IP cap");
    expect(issue?.text).toMatch(
      /### Issue #12 [\s\S]*<data[\s\S]*Per-IP cap[\s\S]*Limit requests per IP[\s\S]*<\/data/,
    );
    const acknowledged = await queue.acknowledgeNext(session, "dropping it");
    expect(acknowledged.ok && acknowledged.value.id).toBe(reply!.id);
  });

  test("a message source is acknowledged before an earlier issue source", async () => {
    const s = await seeded();
    const { id, session } = await runningShaping(s);
    const queue = s.app.resolve(InputQueueToken);
    const context = await queue.acknowledgeNext(session, "on it");
    if (!context.ok) throw new Error(context.error.code);
    // The issue comes first, so the acknowledgement must pass over it.
    await addSources(s.app, id, [issueSource(14, "Cap per key"), replySource]);
    await until(
      async () => (await inputsOf(s.app, session)).filter((i) => i.state !== "queued").length === 3,
      "sources delivered",
    );
    const acknowledged = await queue.acknowledgeNext(session, "dropping it");
    const [, issue, reply] = await inputsOf(s.app, session);
    expect(issue?.class).toBe("signal");
    expect(issue?.text).toContain("Issue 14");
    expect(reply?.class).toBe("instruction");
    expect(reply?.text).toContain("drop the CLI part");
    expect(reply?.text).not.toContain("<data");
    expect(acknowledged.ok && acknowledged.value.id).toBe(reply!.id);
  });

  test("other steps of a Shaping ensure nothing", async () => {
    const s = await seeded();
    const { id, session } = await runningShaping(s);
    const reads = s.knobs.calls;
    const recorded = await s.app
      .resolve(ShapingsToken)
      .recordFindings(
        id,
        [{ claim: "c", status: "confirmed", evidence: [{ kind: "file", path: "a.ts", line: 1 }] }],
        "agent",
      );
    if (!recorded.ok) throw new Error(recorded.error.code);
    // Ensures of one Shaping run in order: this one ends after any the findings had started.
    await addSources(s.app, id, [issueSource(14, "Cap per key")]);
    await until(async () => (await inputsOf(s.app, session)).length === 2, "source");
    expect(s.knobs.calls - reads).toBe(1);
  });

  test("approving or declining closes the session", async () => {
    const { app, projectId } = await seeded();
    const declined = await openShaping(app, projectId, { title: "A", number: 1 });
    const approved = await openShaping(app, projectId, { title: "B", number: 2 });
    for (const id of [declined, approved])
      await until(async () => (await shapingSessionsOf(app, id)).length === 1, "session");
    const shapings = app.resolve(ShapingsToken);
    const brief = await shapings.submitBrief(approved, briefFor(2), "agent");
    if (!brief.ok) throw new Error(brief.error.code);
    await decliner(app, declined);
    const done = await answerReview(app, approved, "approve");
    if (!done.ok) throw new Error(done.error.code);
    for (const id of [declined, approved])
      await until(
        async () => (await shapingSessionsOf(app, id)).every((s) => s.state === "closed"),
        "closed",
      );
  });

  test("ensure tells an opened session, a live one and none for a declined Shaping", async () => {
    const clock = new ManualClock(new Date("2026-12-20T10:00:00Z"));
    const { app, projectId } = await seeded({ clock, timers: manualTimers() });
    const sessions = app.resolve(ShapingSessionsToken);
    const id = await openShaping(app, projectId, { title: "A", number: 1 });
    // The activation handler may have opened it first; this call finds it either way.
    await sessions.ensure(id);
    expect(await sessions.ensure(id)).toBe("live");
    await decliner(app, id);
    await until(
      async () => (await shapingSessionsOf(app, id)).every((s) => s.state === "closed"),
      "closed",
    );
    // Past the replacement delay, so the answer is the source's.
    clock.advance(90_000);
    expect(await sessions.ensure(id)).toBe("none");
  });

  test("a failed Shaping session is replaced", async () => {
    const s = await waitingShaping();
    expect(await shapingRolesOf(s.app, s.id)).toHaveLength(1);
    s.pass(10_000);
    await until(async () => (await shapingRolesOf(s.app, s.id)).length === 2, "replacement");
    const [, second] = await shapingRolesOf(s.app, s.id);
    if (second === undefined) throw new Error("no replacement");
    const record = await sqliteSessionRepository(s.app.resolve(StoreToken)).find(second.id);
    expect(record?.generation).toBe(2);
  });

  test("declining cancels a waiting replacement", async () => {
    const logs: Line[] = [];
    const s = await waitingShaping(logs);
    await decliner(s.app, s.id);
    await expectCancelled(s, logs);
  });

  test("approving cancels a waiting replacement", async () => {
    const logs: Line[] = [];
    const s = await waitingShaping(logs);
    const shapings = s.app.resolve(ShapingsToken);
    const brief = await shapings.submitBrief(s.id, briefFor(12), "agent");
    if (!brief.ok) throw new Error(brief.error.code);
    const done = await answerReview(s.app, s.id, "approve");
    if (!done.ok) throw new Error(done.error.code);
    await expectCancelled(s, logs);
  });

  test("disposed container opens no waiting replacement", async () => {
    const s = await waitingShaping();
    const creates = spyOn(s.port, "create");
    apps.splice(apps.indexOf(s.app), 1);
    await s.app.dispose();
    expect(s.timers.pending()).toBe(0);
    s.pass(10_000);
    expect(creates).not.toHaveBeenCalled();
  });

  test("scout exit does not reopen", async () => {
    const { app, port, projectId } = await seeded();
    const id = await openShaping(app, projectId);
    await launched(app, port, id);
    const project = (await app.resolve(ProjectsToken).list())[0];
    if (project === undefined) throw new Error("no project");
    const opened = await app.resolve(SessionPoolToken).open({
      projectId,
      subject: { kind: "shaping", id },
      role: "scout",
      cwd: project.clonePath,
      work: { kind: "scout" },
      taskId: "scout-1",
    });
    if (!opened.ok) throw new Error(opened.error.code);
    // The scout stays pending (no basic model); its end event alone must not reopen anything.
    await app.resolve(EventBusToken).publish([
      {
        id: idOf("event", "scout-ended"),
        occurredAt: new Date(0),
        projectId,
        type: "session.ended",
        payload: { sessionId: opened.value, reason: "exited" },
      },
    ]);
    await Bun.sleep(100);
    expect(await shapingRolesOf(app, id)).toHaveLength(1);
  });

  test("a restart opens no second session", async () => {
    const first = await seeded();
    const id = await openShaping(first.app, first.projectId);
    await launched(first.app, first.port, id);
    apps.splice(apps.indexOf(first.app), 1);
    await first.app.dispose();
    // A real agent resumes its stored session; the scripted adapter starts empty, so it opens one.
    const resumable = new ScriptedAcpSessions();
    resumable.resume = (req) => resumable.create(req);
    const second = await setup({ port: resumable });
    second.app.resolve(McpOriginToken).set(ORIGIN);
    await sessionStartOf(second.app);
    await Bun.sleep(100);
    expect(await shapingRolesOf(second.app, id)).toHaveLength(1);
  });

  test("start opens the missing session", async () => {
    const knobs = newKnobs();
    const first = await seeded({ knobs });
    // The project lookup fails from the activation on, so the handler opens nothing.
    first.app.resolve(EventBusToken).subscribe("shaping.activated", () => {
      knobs.failAfter = knobs.calls;
    });
    const id = await openShaping(first.app, first.projectId);
    await Bun.sleep(50);
    expect(await shapingSessionsOf(first.app, id)).toHaveLength(0);
    apps.splice(apps.indexOf(first.app), 1);
    await first.app.dispose();
    const second = await setup({ port: new ScriptedAcpSessions() });
    second.app.resolve(McpOriginToken).set(ORIGIN);
    await sessionStartOf(second.app);
    await until(async () => (await shapingRolesOf(second.app, id)).length === 1, "session");
  });

  /** The resume of every stored session fails. */
  function unresumable(): ScriptedAcpSessions {
    const port = new ScriptedAcpSessions();
    port.resume = async () => err(domainError("unavailable", "scripted: gone"));
    return port;
  }

  async function restartUnresumable(first: Awaited<ReturnType<typeof seeded>>, logs: Line[]) {
    apps.splice(apps.indexOf(first.app), 1);
    await first.app.dispose();
    const clock = new ManualClock(new Date("2026-12-20T10:00:00Z"));
    const timers = manualTimers();
    const next = await setup({ port: unresumable(), logs, clock, timers });
    next.app.resolve(McpOriginToken).set(ORIGIN);
    await sessionStartOf(next.app);
    return { ...next, clock, timers };
  }

  /** Stores generations 2 to 7 of the Shaping's session: all failed but the last, which is idle. */
  async function spendLimits(app: Scope, session: SessionId) {
    const repo = sqliteSessionRepository(app.resolve(StoreToken));
    const rec = await repo.find(session);
    if (rec === undefined) throw new Error("no session");
    for (const generation of [2, 3, 4, 5, 6, 7]) {
      const id = idOf("session", `s-${generation}`);
      await repo.insert({ ...rec, id, generation });
      await repo.setState(id, generation === 7 ? "idle" : "failed");
    }
  }

  test("Failed resume is replaced at once", async () => {
    const first = await seeded();
    const id = await openShaping(first.app, first.projectId);
    await spendLimits(first.app, await launched(first.app, first.port, id));
    const logs: Line[] = [];
    const next = await restartUnresumable(first, logs);
    const sessions = await shapingRolesOf(next.app, id);
    expect(sessions).toHaveLength(8);
    expect(sessions.find((s) => s.id === idOf("session", "s-7"))?.state).toBe("failed");
    const opened = sessions.at(-1)!;
    const repo = sqliteSessionRepository(next.app.resolve(StoreToken));
    expect((await repo.find(opened.id))?.generation).toBe(8);
    expect(next.timers.pending()).toBe(0);
    expect(logs).toEqual([]);

    // The failure cap decides about the next one.
    await until(() => next.port.requestOf(opened.id) !== undefined, "successor launched");
    next.port.emit(opened.id, { kind: "exited", code: 1 });
    await until(() => logs.length > 0, "cap logged");
    expect(logs.map((l) => l.msg)).toEqual(["shaping session failure cap reached"]);
    expect(await shapingRolesOf(next.app, id)).toHaveLength(8);
  });

  test("Limits apply to the replacement", async () => {
    const first = await seeded();
    const id = await openShaping(first.app, first.projectId);
    await launched(first.app, first.port, id);
    const next = await restartUnresumable(first, []);
    const opened = (await shapingRolesOf(next.app, id)).at(-1)!;
    expect(await shapingRolesOf(next.app, id)).toHaveLength(2);
    await until(() => next.port.requestOf(opened.id) !== undefined, "successor launched");
    next.port.emit(opened.id, { kind: "exited", code: 1 });
    await until(() => next.timers.pending() === 1, "waiting replacement");
    expect(await shapingRolesOf(next.app, id)).toHaveLength(2);
    next.clock.advance(30_000);
    next.timers.tick(30_000);
    await until(async () => (await shapingRolesOf(next.app, id)).length === 3, "third session");
  });

  test("Container without an origin", async () => {
    const knobs = newKnobs();
    const first = await seeded({ knobs });
    first.app.resolve(EventBusToken).subscribe("shaping.activated", () => {
      knobs.failAfter = knobs.calls;
    });
    const shapingId = await openShaping(first.app, first.projectId);
    // Ensures of one Shaping run in order: this one ends after that of the activation.
    await first.app.resolve(ShapingSessionsToken).ensure(shapingId);
    const changeId = await seedChange(first.app.resolve(StoreToken), first.projectId, "c-1");
    apps.splice(apps.indexOf(first.app), 1);
    await first.app.dispose();

    const { app } = await setup();
    const done = sessionStartOf(app);
    apps.splice(apps.indexOf(app), 1);
    await app.dispose();
    await done;
    const { app: after } = await setup();
    const pool = after.resolve(SessionPoolToken);
    expect(await pool.listSessions({ shapingId })).toEqual([]);
    expect(await pool.listSessions({ changeId })).toEqual([]);
  });

  test("start pass continues past a failing Shaping", async () => {
    const logs: Line[] = [];
    const { app, projectId } = await seeded({ logs });
    const id = await openShaping(app, projectId);
    await until(async () => (await shapingSessionsOf(app, id)).length === 1, "session");
    const broken = idOf("project", "broken") as ProjectId;
    const real = app.resolve(ProjectsToken);
    const shapings = app.resolve(ShapingsToken);
    const resolver = {
      resolve: ((t: unknown) => {
        if (t === ProjectsToken)
          return {
            ...real,
            list: async () => [{ ...(await real.list())[0], id: broken }, ...(await real.list())],
          };
        if (t === ShapingsToken)
          return {
            ...shapings,
            listShapings: (p: ProjectId) =>
              p === broken ? Promise.reject(new Error("boom")) : shapings.listShapings(p),
          };
        return app.resolve(t as never);
      }) as Scope["resolve"],
    };
    await shapingSessionsStartOf(resolver)();
    expect(logs.map((l) => l.msg)).toContain("shaping sessions start: shapings not listed");
    expect(await shapingRolesOf(app, id)).toHaveLength(1);
  });

  test("session.ended publish does not wait for ensure", async () => {
    const knobs = newKnobs();
    const { app, port, projectId } = await seeded({ knobs });
    const id = await openShaping(app, projectId);
    const first = await launched(app, port, id);
    let release: () => void = () => {};
    knobs.gate = new Promise<void>((resolve) => (release = resolve));
    const publish = app.resolve(EventBusToken).publish([
      {
        id: idOf("event", "ended-1"),
        occurredAt: new Date(0),
        projectId,
        type: "session.ended",
        payload: { sessionId: first, reason: "exited" },
      },
    ]);
    // The handler's `ensure` is stuck on the gated source read; the publish still returns.
    const winner = await Promise.race([
      publish.then(() => "published"),
      Bun.sleep(1000).then(() => "stuck"),
    ]);
    release();
    expect(winner).toBe("published");
    await publish;
  });

  test("a failing handler is logged", async () => {
    const logs: Line[] = [];
    const knobs = newKnobs();
    const { app, projectId } = await seeded({ logs, knobs });
    knobs.failAfter = knobs.calls + 1;
    knobs.failure = "throw";
    const first = await openShaping(app, projectId, { title: "A", number: 1 });
    await until(() => logs.some((l) => l.msg === "shaping session handler failed"), "log");
    const line = logs.find((l) => l.msg === "shaping session handler failed");
    expect(line?.fields).toMatchObject({ shapingId: first, error: "Error" });
    knobs.failAfter = Number.POSITIVE_INFINITY;
    const second = await openShaping(app, projectId, { title: "B", number: 2 });
    await until(async () => (await shapingSessionsOf(app, second)).length === 1, "second session");
  });

  test("disposed container ignores Shaping events", async () => {
    const knobs = newKnobs();
    const { app, bus, projectId } = await seeded({ knobs });
    const id = await openShaping(app, projectId);
    await until(async () => (await shapingSessionsOf(app, id)).length === 1, "session");
    await app.dispose();
    apps.splice(apps.indexOf(app), 1);
    const reads = knobs.calls;
    await bus.publish([
      {
        id: idOf("event", "e-1"),
        occurredAt: new Date(0),
        projectId,
        type: "shaping.activated",
        payload: { shapingId: id },
      },
      {
        id: idOf("event", "e-2"),
        occurredAt: new Date(0),
        projectId,
        type: "shaping.step-recorded",
        payload: { shapingId: id, step: "sources-added" },
      },
    ]);
    await Bun.sleep(50);
    expect(knobs.calls).toBe(reads);
  });
});

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { idOf, type EventType } from "@livespec/contracts";
import { InMemoryEventBus } from "@livespec/contracts/fakes";
import type { Scope } from "@livespec/di";
import { sqliteUnitRepositories } from "@livespec/units";
import { fakeForgeAdapters } from "@livespec/forge/testing";
import { InMemoryKeychain } from "@livespec/mcp-library/fakes";
import { testAppConfig } from "@livespec/config/testing";
import { composeApp } from "../../../apps/web/src/lib/server/composition/compose.ts";
import {
  AgentSessionsToken,
  ChangesToken,
  DialogItemSourcesToken,
  EventBusToken,
  InputQueueToken,
  MainSessionsToken,
  McpOriginToken,
  RequestsToken,
  ScoutsToken,
  SessionPoolToken,
  StoreToken,
  TimelineActionsToken,
  TimelineStampsToken,
  TimelinesToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { startTimelines } from "../../../apps/web/src/lib/server/composition/wire-timelines.ts";
import { timelineStepId } from "../../../apps/web/src/lib/features/timelines/domain.ts";
import type { TimelineService } from "../../../apps/web/src/lib/features/timelines/server/timeline.service.ts";
import { must } from "../../../packages/changes/tests/server/test-support.ts";
import {
  createWorld,
  mainSessionOf,
  openShaping,
  ScriptedAcpSessions,
  seedInlineUnit,
  seedProject,
  startChange,
  until,
  wireSessions,
  type SessionWorld,
} from "../support/sessions.ts";

let world: SessionWorld | undefined;
let app: Scope | undefined;
let dir: string | undefined;
afterEach(async () => {
  await app?.dispose();
  await world?.dispose();
  if (dir !== undefined) {
    // Materialised skills are read-only; make them removable.
    await Bun.$`chmod -R u+w ${dir}`.quiet().nothrow();
    await rm(dir, { recursive: true, force: true });
  }
  app = world = dir = undefined;
});

/** Counts the subscriptions that are not released yet. */
class CountingBus extends InMemoryEventBus {
  held = 0;
  // oxlint-disable-next-line typescript/no-explicit-any -- test fake: forwards every overload unchanged
  override subscribe(...args: [any, any]): () => void {
    const off = super.subscribe(...args);
    this.held += 1;
    return () => {
      this.held -= 1;
      off();
    };
  }
}

describe("timelines composition", () => {
  test("Timelines resolve", async () => {
    world = await createWorld();
    const bus = new CountingBus();
    app = wireSessions(world, { agentSessions: new ScriptedAcpSessions(), bus });
    const before = bus.held;
    startTimelines(app);
    expect(bus.held).toBeGreaterThan(before);
    const { projectId } = await seedProject(world, app);
    const id = await startChange(app, projectId);
    const source = app.resolve(DialogItemSourcesToken).get("change");
    expect(await source?.load(id)).toMatchObject({ title: "per-ip-cap", body: { projectId } });
    const version = await source?.version?.(id);
    must(await app.resolve(ChangesToken).pause(id, "user"));
    expect(await source?.version?.(id)).not.toBe(version ?? "");
    const stamps = app.resolve(TimelineStampsToken);
    await app.dispose();
    app = undefined;
    const last = stamps.change(id, projectId);
    const type: EventType = "change.paused";
    await bus.publish([
      {
        id: idOf("event", "after-dispose"),
        type,
        occurredAt: new Date(0),
        projectId,
        payload: { changeId: id },
      },
    ]);
    expect(stamps.change(id, projectId)).toBe(last);
  });

  test("every dialog kind loads its own item through the real modules", async () => {
    world = await createWorld();
    const w = world;
    const wired = wireSessions(w, { agentSessions: new ScriptedAcpSessions() });
    app = wired;
    const { projectId } = await seedProject(w, wired);
    const pool = wired.resolve(SessionPoolToken);
    const requests = wired.resolve(RequestsToken);

    /** A change and a Shaping with a unit, requests, a scout and sessions of their own. */
    async function owner(name: string, number: number) {
      const changeId = await startChange(wired, projectId);
      // The units are read only once the change has a plan.
      const plan = {
        changeId,
        projectId,
        changeName: name,
        version: 1,
        revision: 1,
        revisedAt: new Date(0),
      };
      await sqliteUnitRepositories(wired.resolve(StoreToken)).savePlan(plan, 0);
      await seedInlineUnit(w, changeId, { name: `unit-${name}`, files: [`${name}.ts`] });
      const main = await mainSessionOf(wired, changeId);
      if (main === undefined) throw new Error("no main session stored");
      const asked = await requests.open({
        projectId,
        kind: "question",
        subject: { kind: "change", changeId },
        origin: { phaseId: "define", phaseKind: "specify", iteration: 1 },
        asker: main,
        content: {
          ask: `ask ${name}`,
          whyNow: "The limiter needs an address",
          evidence: [{ kind: "change", id: changeId, version: 1 }],
          options: [
            { id: "socket", label: "Socket", consequence: "uses the socket", recommended: true },
            { id: "port", label: "Port", consequence: "uses the port", recommended: false },
          ],
          ifNotAnswered: { blocking: true, onLater: "the change waits" },
        },
      });
      must(asked);
      const taskId = `task-${name}`;
      const scout = must(
        await pool.open({
          projectId,
          subject: { kind: "change", id: changeId },
          role: "scout",
          cwd: w.dir,
          work: { kind: "scout" },
          taskId,
        }),
      );
      must(
        await wired.resolve(ScoutsToken).open({
          id: scout,
          taskId,
          projectId,
          subject: { kind: "change", changeId },
          dispatcher: main,
          task: `Survey ${name}`,
        }),
      );
      const shapingId = await openShaping(wired, projectId, { title: `Shaping ${name}`, number });
      await until(async () => (await pool.listSessions({ shapingId })).length === 1, "session");
      const [shapingSession] = await pool.listSessions({ shapingId });
      if (shapingSession === undefined) throw new Error("no Shaping session");
      return { changeId, main, scout, shapingId, shapingSession: shapingSession.id };
    }

    const mine = await owner("mine", 12);
    const other = await owner("other", 13);
    const load = async (kind: string, id: string) => {
      const item = await wired.resolve(DialogItemSourcesToken).get(kind)?.load(id);
      if (item === null || item === undefined) throw new Error(`no item ${kind}:${id}`);
      return { title: item.title, body: item.body, text: JSON.stringify(item) };
    };
    const foreign = [...Object.values(other), "unit-other", "ask other", "Survey other"];

    const change = await load("change", mine.changeId);
    expect(change.title).toBe("per-ip-cap");
    for (const own of [mine.main, mine.scout, "unit-mine", "ask mine", "scout · Survey mine"]) {
      expect(change.text).toContain(own);
    }
    const shaping = await load("shaping", mine.shapingId);
    expect(shaping.title).toBe("Shaping mine");
    expect(shaping.text).toContain(mine.shapingSession);
    const main = await load("session", mine.main);
    expect([main.title, main.text.includes(mine.changeId)]).toEqual(["main", true]);
    const own = await load("session", mine.shapingSession);
    expect([own.title, own.text.includes("Shaping mine")]).toEqual(["shaping", true]);

    const steps = await wired.resolve(ChangesToken).timeline(mine.changeId);
    const entered = steps.find((s) => s.kind === "phase-entered");
    const inputs = await wired.resolve(InputQueueToken).list({ sessionId: mine.main });
    const key = `change:${mine.changeId}:phase:define:1`;
    const entry = inputs.find((i) => i.idempotencyKey === key);
    if (entry === undefined) throw new Error("no phase entry in the queue");
    const ref = { kind: "change", id: mine.changeId } as const;
    const step = await load("timeline-step", timelineStepId(ref, `s${entered?.seq}`));
    expect(step.body).toMatchObject({ brief: [{ kind: "text", text: entry.text }] });

    for (const item of [change, shaping, main, own, step]) {
      for (const text of foreign) expect(item.text).not.toContain(text);
    }
  });

  test("Interrupt and New session act on the pool's sessions", async () => {
    world = await createWorld();
    const port = new ScriptedAcpSessions();
    app = wireSessions(world, { agentSessions: port });
    const { projectId } = await seedProject(world, app);
    app.resolve(McpOriginToken).set("http://127.0.0.1:4321");
    const id = await startChange(app, projectId);
    const main = await mainSessionOf(app, id);
    if (main === undefined) throw new Error("no main session stored");
    const pool = app.resolve(SessionPoolToken);
    await until(async () => (await pool.session(main))?.state === "running", "running turn");
    const actions = app.resolve(TimelineActionsToken);
    const ref = { kind: "change", id } as const;
    must(await actions.run(ref, "interrupt"));
    await until(async () => (await pool.session(main))?.state === "idle", "idle main session");
    const item = await app.resolve(TimelinesToken).item(ref);
    expect(item?.body).toMatchObject({ actions: ["pause", "new-session"] });
    must(await actions.run(ref, "new-session"));
    expect(await mainSessionOf(app, id)).not.toBe(main);
    expect((await pool.session(main))?.state).toBe("closed");
  });

  async function newSessionBriefsOnce(readFirst: boolean): Promise<void> {
    world = await createWorld();
    const port = new ScriptedAcpSessions();
    app = wireSessions(world, { agentSessions: port });
    const { projectId } = await seedProject(world, app);
    // Without an origin nothing is launched, so the briefing stays queued and unread.
    if (readFirst) app.resolve(McpOriginToken).set("http://127.0.0.1:4321");
    const id = await startChange(app, projectId);
    const main = await mainSessionOf(app, id);
    if (main === undefined) throw new Error("no main session stored");
    const queue = app.resolve(InputQueueToken);
    const unread = () => queue.list({ sessionId: main }, { states: ["queued", "delivered"] });
    const pool = app.resolve(SessionPoolToken);
    if (readFirst) {
      await until(async () => {
        if ((await port.state(main)).ok) port.finishTurn(main);
        return (await unread()).length === 0 && (await pool.session(main))?.state === "idle";
      }, "briefing read");
    }
    expect(await unread()).toHaveLength(readFirst ? 0 : 2);
    must(await app.resolve(TimelineActionsToken).run({ kind: "change", id }, "new-session"));
    const successor = await mainSessionOf(app, id);
    if (successor === undefined || successor === main) throw new Error("not replaced");
    const keys = (await queue.list({ sessionId: successor })).map((i) => i.idempotencyKey);
    const suffix = readFirst ? `:${successor}` : "";
    expect(keys.filter((k) => !k.startsWith("session:")).toSorted()).toEqual([
      `change:${id}:context${suffix}`,
      `change:${id}:phase:define:1${suffix}`,
    ]);
  }

  test("New session briefs the successor once when the old session had read its briefing", () =>
    newSessionBriefsOnce(true));

  test("New session briefs the successor once when the old session had not read its briefing", () =>
    newSessionBriefsOnce(false));

  test("Dialog follows the successor", async () => {
    world = await createWorld();
    const port = new ScriptedAcpSessions();
    app = wireSessions(world, { agentSessions: port });
    const { projectId } = await seedProject(world, app);
    app.resolve(McpOriginToken).set("http://127.0.0.1:4321");
    const id = await startChange(app, projectId);
    const main = await mainSessionOf(app, id);
    if (main === undefined) throw new Error("no main session stored");
    const pool = app.resolve(SessionPoolToken);
    await until(async () => (await pool.session(main))?.state === "running", "running turn");
    must(await pool.close(main));
    const { session } = must(await app.resolve(MainSessionsToken).replaceEnded(id));
    await until(async () => (await pool.session(session))?.state === "running", "successor turn");
    const ref = { kind: "change", id } as const;
    const item = await app.resolve(TimelinesToken).item(ref);
    expect(item?.body).toMatchObject({ actions: ["pause", "interrupt", "new-session"] });
    must(await app.resolve(TimelineActionsToken).run(ref, "interrupt"));
    await until(async () => (await pool.session(session))?.state === "idle", "idle successor");
  });

  test("the development seams replace the agent sessions and wrap the service", async () => {
    dir = await mkdtemp(join(tmpdir(), "livespec-timelines-"));
    const agentSessions = new ScriptedAcpSessions();
    const wrapped: TimelineService[] = [];
    app = await composeApp(
      testAppConfig({ dataDir: dir, storage: { databasePath: join(dir, "livespec.db") } }),
      {
        home: "/home/u",
        env: {},
        input: { argv: [], env: { LIVESPEC_DATA_DIR: dir }, platform: "linux", home: "/home/u" },
        keychain: new InMemoryKeychain(),
        forge: () => fakeForgeAdapters(),
        ui: {
          agentSessions,
          decorateTimelineService: (service) => {
            const copy = { ...service };
            wrapped.push(copy);
            return copy;
          },
        },
      },
    );
    expect(app.resolve(AgentSessionsToken)).toBe(agentSessions);
    expect([app.resolve(TimelinesToken)]).toEqual(wrapped);
    const projectId = idOf("project", "p1");
    const id = idOf("change", "c1");
    // Counted without resolving the stamps first: they subscribe at start.
    await app.resolve(EventBusToken).publish([
      {
        id: idOf("event", "e1"),
        type: "change.paused",
        occurredAt: new Date(0),
        projectId,
        payload: { changeId: id },
      },
    ]);
    expect(app.resolve(TimelineStampsToken).change(id, projectId)).toEndWith(".1");
  });
});

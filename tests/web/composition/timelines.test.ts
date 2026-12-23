import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { idOf, type EventType } from "@livespec/contracts";
import { InMemoryEventBus } from "@livespec/contracts/fakes";
import type { Scope } from "@livespec/di";
import { fakeForgeAdapters } from "@livespec/forge/testing";
import { InMemoryKeychain } from "@livespec/mcp-library/fakes";
import { testAppConfig } from "@livespec/config/testing";
import { composeApp } from "../../../apps/web/src/lib/server/composition/compose.ts";
import {
  AgentSessionsToken,
  ChangesToken,
  DialogItemSourcesToken,
  EventBusToken,
  McpOriginToken,
  SessionPoolToken,
  TimelineActionsToken,
  TimelineStampsToken,
  TimelinesToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { startTimelines } from "../../../apps/web/src/lib/server/composition/wire-timelines.ts";
import type { TimelineService } from "../../../apps/web/src/lib/features/timelines/server/timeline.service.ts";
import { must } from "../../../packages/changes/tests/server/test-support.ts";
import {
  createWorld,
  mainSessionOf,
  ScriptedAcpSessions,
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

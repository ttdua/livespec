import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { idOf, type ProjectId, type SessionId } from "@livespec/contracts";
import type { Scope } from "@livespec/di";
import { sqliteFixLoopRepository, type ReviewDispatch } from "@livespec/fix-loop";
import { reviewOf } from "@livespec/fix-loop/testing";
import { sqliteSurveyRepository, type Survey } from "@livespec/scouts";
import { surveyOf } from "@livespec/scouts/testing";
import type { SessionRecord } from "@livespec/session-pool";
import { sqliteSessionRepository } from "@livespec/session-pool/server";
import { sqliteShapingRepositories, type Shaping } from "@livespec/shapings";
import { migrateToLatest, openStore, storeMigrations } from "@livespec/store";
import { openWorkOf } from "../../../apps/web/src/lib/server/composition/open-work.ts";
import {
  ChangesToken,
  McpOriginToken,
  SessionPoolToken,
  StoreToken,
  type AppDatabase,
  type Store,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import {
  createWorld,
  mainSessionOf,
  ScriptedAcpSessions,
  seedProject,
  seedChange,
  SESSION_MODULES,
  STARTED,
  startChange,
  until,
  wireSessions,
  type SessionWorld,
} from "../support/sessions.ts";

const ORIGIN = "http://127.0.0.1:4321";
const AT = new Date("2026-12-20T09:00:00Z");
const PROJECT = idOf("project", "p-1");

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup();
});

async function realStore(): Promise<Store> {
  const dir = await mkdtemp(join(tmpdir(), "livespec-open-work-"));
  const store = openStore<AppDatabase>(join(dir, "livespec.db"));
  cleanups.push(async () => {
    await store.destroy();
    await rm(dir, { recursive: true, force: true });
  });
  await migrateToLatest(store, [storeMigrations, ...SESSION_MODULES]);
  return store;
}

async function seedShaping(store: Store, id: string, state: Shaping["state"]): Promise<void> {
  await sqliteShapingRepositories(store).insert(
    {
      id: idOf("shaping", id),
      projectId: PROJECT,
      title: id,
      openedAt: AT,
      updatedAt: AT,
      pin: { packId: "agent-skills", versionId: "v1", number: 1 },
      round: 1,
      state,
      version: 1,
    },
    [],
  );
}

const change = (id: string, taskId = `change:${id}`) =>
  ({ subject: { kind: "change", id: idOf("change", id) }, taskId }) as const;
const shaping = (id: string, taskId = `shaping:${id}`) =>
  ({ subject: { kind: "shaping", id: idOf("shaping", id) }, taskId }) as const;

describe("openWorkOf", () => {
  test("the work of a change is open while it is started, also when paused", async () => {
    const store = await realStore();
    await seedChange(store, PROJECT, "started");
    await seedChange(store, PROJECT, "paused", { ...STARTED, paused: true });
    await seedChange(store, PROJECT, "waiting", { stage: "not-started" });
    await seedChange(store, PROJECT, "abandoned", {
      stage: "closed",
      outcome: { kind: "abandoned" },
      closedAt: AT,
    });
    const openWork = openWorkOf(store);
    expect(await openWork(change("started"))).toBe(true);
    expect(await openWork(change("paused"))).toBe(true);
    expect(await openWork(change("waiting"))).toBe(false);
    expect(await openWork(change("abandoned"))).toBe(false);
    expect(await openWork(change("unknown"))).toBe(false);
  });

  test("the work of a Shaping is open while it is active", async () => {
    const store = await realStore();
    await seedShaping(store, "active", { stage: "active", activatedAt: AT });
    await seedShaping(store, "queued", { stage: "queued" });
    await seedShaping(store, "declined", { stage: "declined", closedAt: AT, reason: "no" });
    const openWork = openWorkOf(store);
    expect(await openWork(shaping("active"))).toBe(true);
    expect(await openWork(shaping("queued"))).toBe(false);
    expect(await openWork(shaping("declined"))).toBe(false);
    expect(await openWork(shaping("unknown"))).toBe(false);
  });

  test("a stored review dispatch keeps the work open until it has ended", async () => {
    const store = await realStore();
    await seedChange(store, PROJECT, "c");
    const states: Record<string, ReviewDispatch["state"]> = {
      opening: { kind: "opening" },
      running: { kind: "running", reminded: false },
      ended: { kind: "ended", at: AT },
      cancelled: { kind: "cancelled", reason: "phase-left", at: AT },
    };
    for (const [name, state] of Object.entries(states)) {
      await sqliteFixLoopRepository(store).putReview(
        reviewOf({
          sessionId: idOf("session", name),
          taskId: `review:${name}`,
          changeId: idOf("change", "c"),
          state,
        }),
      );
    }
    const openWork = openWorkOf(store);
    expect(await openWork(change("c", "review:opening"))).toBe(true);
    expect(await openWork(change("c", "review:running"))).toBe(true);
    expect(await openWork(change("c", "review:ended"))).toBe(false);
    expect(await openWork(change("c", "review:cancelled"))).toBe(false);
  });

  test("a stored survey keeps the work open until it is closed", async () => {
    const store = await realStore();
    await seedShaping(store, "sh", { stage: "active", activatedAt: AT });
    const states: Record<string, Survey["state"]> = {
      open: { kind: "open" },
      submitted: { kind: "submitted", result: { summary: "s", openPoints: [] }, closedAt: AT },
      abandoned: { kind: "abandoned", closedAt: AT },
    };
    for (const [name, state] of Object.entries(states)) {
      const survey = surveyOf({
        id: idOf("session", name),
        taskId: `scout:${name}`,
        subject: { kind: "shaping", shapingId: idOf("shaping", "sh") },
      });
      await sqliteSurveyRepository(store).insertIfAbsent(survey);
      await sqliteSurveyRepository(store).saveState({ ...survey, state, version: 2 });
    }
    const openWork = openWorkOf(store);
    expect(await openWork(shaping("sh", "scout:open"))).toBe(true);
    expect(await openWork(shaping("sh", "scout:submitted"))).toBe(false);
    expect(await openWork(shaping("sh", "scout:abandoned"))).toBe(false);
  });

  test("an unknown task counts as open, and each call reads the store again", async () => {
    const store = await realStore();
    await seedChange(store, PROJECT, "c");
    const openWork = openWorkOf(store);
    const task = change("c", "scout:later");
    expect(await openWork(task)).toBe(true);
    const survey = surveyOf({ taskId: task.taskId });
    await sqliteSurveyRepository(store).insertIfAbsent(survey);
    await sqliteSurveyRepository(store).saveState({
      ...survey,
      state: { kind: "abandoned", closedAt: AT },
      version: 2,
    });
    expect(await openWork(task)).toBe(false);
  });
});

describe("open work wiring", () => {
  type Running = { world: SessionWorld; port: ScriptedAcpSessions; app: Scope };

  async function firstApp(): Promise<Running & { projectId: ProjectId }> {
    const world = await createWorld();
    cleanups.push(() => world.dispose());
    const port = new ScriptedAcpSessions();
    const app = wireSessions(world, { agentSessions: port });
    const { projectId } = await seedProject(world, app);
    return { world, port, app, projectId };
  }

  /** A new container on the same data, recovered; `started` counts the agent sessions asked for. */
  async function restarted({ world, app }: Running) {
    await app.dispose();
    const port = new ScriptedAcpSessions();
    const create = spyOn(port, "create");
    const resume = spyOn(port, "resume");
    const next = wireSessions(world, { agentSessions: port });
    cleanups.push(() => next.dispose());
    next.resolve(McpOriginToken).set(ORIGIN);
    await next.resolve(SessionPoolToken).recovered();
    return {
      started: (s: SessionId) =>
        [...create.mock.calls, ...resume.mock.calls].some(([r]) => r.sessionId === s),
      stateOf: async (s: SessionId): Promise<SessionRecord["state"] | undefined> =>
        (await sqliteSessionRepository(next.resolve(StoreToken)).find(s))?.state,
    };
  }

  test("Abandoned change at a restart", async () => {
    const first = await firstApp();
    first.app.resolve(McpOriginToken).set(ORIGIN);
    const changeId = await startChange(first.app, first.projectId);
    const main = await mainSessionOf(first.app, changeId);
    if (main === undefined) throw new Error("no main session stored");
    await until(() => first.port.delivered(main).length > 0, "context delivered");
    first.port.close = async () => {
      throw new Error("agent gone");
    };
    const abandoned = await first.app.resolve(ChangesToken).abandon(changeId, "user");
    expect(abandoned.ok).toBe(true);
    const stored = await sqliteSessionRepository(first.app.resolve(StoreToken)).find(main);
    expect(stored?.state).not.toBe("closed");

    const next = await restarted(first);
    expect(await next.stateOf(main)).toBe("closed");
    expect(next.started(main)).toBe(false);
  });

  test("Ended review at a restart", async () => {
    const first = await firstApp();
    const changeId = await startChange(first.app, first.projectId);
    const reviewer = idOf("session", "s-reviewer");
    const taskId = `review:${reviewer}`;
    const opened = await first.app.resolve(SessionPoolToken).open({
      id: reviewer,
      projectId: first.projectId,
      subject: { kind: "change", id: changeId },
      role: "reviewer",
      cwd: first.world.dir,
      work: { kind: "reviewer" },
      taskId,
    });
    expect(opened.ok).toBe(true);
    await sqliteFixLoopRepository(first.app.resolve(StoreToken)).putReview(
      reviewOf({
        sessionId: reviewer,
        taskId,
        changeId,
        projectId: first.projectId,
        state: { kind: "ended", at: AT },
      }),
    );

    const next = await restarted(first);
    expect(await next.stateOf(reviewer)).toBe("closed");
    expect(next.started(reviewer)).toBe(false);
  });
});

import { domainError, err, type ChangeId, type SessionId } from "@livespec/contracts";
import type { Scope } from "@livespec/di";
import {
  McpOriginToken,
  SessionPoolToken,
} from "../../../../apps/web/src/lib/server/composition/tokens.ts";
import {
  startEffects,
  type AppAdapters,
} from "../../../../apps/web/src/lib/server/composition/wire.ts";
import {
  createWorld,
  mainSessionOf,
  ScriptedAcpSessions,
  seedProject,
  sessionStartOf,
  startChange,
  until,
  wireSessions,
  type SessionWorld,
} from "../../support/sessions.ts";

export const ORIGIN = "http://127.0.0.1:4321";

/** The world of one test and the apps wired on it; `cleanUp` disposes what is left. */
export function restartHarness() {
  let world: SessionWorld | undefined;
  const apps: Scope[] = [];
  const releases: (() => void)[] = [];
  const current = (): SessionWorld => {
    if (world === undefined) throw new Error("no world");
    return world;
  };
  const wire = (port: ScriptedAcpSessions, extra: Partial<AppAdapters> = {}): Scope => {
    const app = wireSessions(current(), { agentSessions: port, extra });
    apps.push(app);
    return app;
  };
  return {
    wire,
    /** The app after a restart, once its effects have run and its start step has ended. */
    async restart(resumes: boolean, extra: Partial<AppAdapters> = {}) {
      const port = resumes ? new ScriptedAcpSessions() : unresumable();
      const app = wire(port, extra);
      await startEffects(app);
      app.resolve(McpOriginToken).set(ORIGIN);
      await sessionStartOf(app);
      return { app, port };
    },
    /** The first app, whose main session has read its briefing and is idle. */
    async briefed(extra: Partial<AppAdapters> = {}) {
      world = await createWorld();
      const port = new ScriptedAcpSessions();
      const app = wire(port, extra);
      const { projectId } = await seedProject(world, app);
      app.resolve(McpOriginToken).set(ORIGIN);
      const changeId = await startChange(app, projectId);
      const s1 = await holderOf(app, changeId);
      for (const count of [1, 2]) {
        await until(() => port.delivered(s1).length >= count, `Input ${count}`);
        port.finishTurn(s1);
      }
      await until(isIdle(app, changeId, s1), "briefed");
      return { app, port, projectId, changeId, s1 };
    },
    /** Called when the test ends, before its apps are disposed. */
    releases,
    world: current,
    async create(): Promise<SessionWorld> {
      world = await createWorld();
      return world;
    },
    /** The app stops: its container is disposed, the store stays. */
    async stop(app: Scope): Promise<void> {
      apps.splice(apps.indexOf(app), 1);
      await app.dispose();
    },
    async cleanUp(): Promise<void> {
      for (const release of releases.splice(0)) release();
      for (const app of apps.splice(0)) await app.dispose().catch(() => undefined);
      await world?.dispose();
      world = undefined;
    },
  };
}

export const sessionsOf = (app: Scope, changeId: ChangeId) =>
  app.resolve(SessionPoolToken).listSessions({ changeId });

export const stateOf = async (app: Scope, changeId: ChangeId, id: SessionId) =>
  (await sessionsOf(app, changeId)).find((s) => s.id === id)?.state;

export async function holderOf(app: Scope, changeId: ChangeId): Promise<SessionId> {
  const id = await mainSessionOf(app, changeId);
  if (id === undefined) throw new Error("no main session");
  return id;
}

export const isIdle = (app: Scope, changeId: ChangeId, id: SessionId) => async () =>
  (await stateOf(app, changeId, id)) === "idle";

/** An adapter that can start sessions but resume none. */
export function unresumable(): ScriptedAcpSessions {
  const port = new ScriptedAcpSessions();
  port.resume = async () => err(domainError("unavailable", "scripted: gone"));
  return port;
}

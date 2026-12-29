import { FakeMainSessions } from "@livespec/changes/fakes";
import { ok, type AgentId, type ChangeId, type SessionId, type UnitId } from "@livespec/contracts";
import { InMemoryEventBus, ManualClock } from "@livespec/contracts/fakes";
import type { Scope } from "@livespec/di";
import { sqliteFixLoopRepository, type LoopReceipt } from "@livespec/fix-loop";
import { ScriptedAgentProbe } from "@livespec/model-pools/fakes";
import { sqliteSessionRepository } from "@livespec/session-pool/server";
import {
  FixLoopToken,
  InputQueueToken,
  McpOriginToken,
  ModelPoolsToken,
  StoreToken,
  UnitsToken,
} from "../../../../apps/web/src/lib/server/composition/tokens.ts";
import {
  bindFixLoopEvents,
  startFixLoop,
} from "../../../../apps/web/src/lib/server/composition/wire-fix-loop.ts";
import { startReviews } from "../../../../apps/web/src/lib/server/composition/wire-reviews.ts";
import { startUnits } from "../../../../apps/web/src/lib/server/composition/wire-units.ts";
import { startEffects } from "../../../../apps/web/src/lib/server/composition/wire.ts";
import {
  AGENT_ID,
  createWorld,
  mainSessionOf,
  MODEL_ID,
  ScriptedAcpSessions,
  seedProject,
  until,
  wireSessions,
  type SessionWorld,
} from "../../support/sessions.ts";
import {
  commitForm,
  formInBuild,
  installUnitsPack,
  SwitchableVerify,
  useUnitsPack,
  type World,
} from "./units-world.ts";

const ORIGIN = "http://127.0.0.1:4321";
/** The tier below that of `MODEL_ID`, which is `deep`. */
export const BROAD_MODEL_ID = "acme/model-broad";
const LEVELS = ["low", "medium", "high", "max"];
const probe = () =>
  new ScriptedAgentProbe({
    [AGENT_ID]: ok({
      models: [MODEL_ID, BROAD_MODEL_ID].map((id) => ({ id, thinkingLevels: LEVELS })),
    }),
  });
export const REPORT = { notes: "done", discoveries: [], testsRun: ["bun test"] };

export type LoopWorld = World & {
  readonly port: ScriptedAcpSessions;
  readonly sessions: SessionWorld;
  readonly clock: ManualClock;
  readonly changeId: ChangeId;
  readonly unitId: UnitId;
  readonly main: SessionId;
};

type Shared = Pick<LoopWorld, "sessions" | "verify" | "clock">;

/** The app over the shared world with the start steps of `composeApp` the loop needs. */
async function start({ sessions, verify, clock }: Shared) {
  const bus = new InMemoryEventBus();
  const port = new ScriptedAcpSessions();
  const app = wireSessions(sessions, {
    agentSessions: port,
    agentProbe: probe(),
    bus,
    extra: { verify, clock },
  });
  await startReviews(app);
  await startUnits(app);
  bindFixLoopEvents(app);
  await startEffects(app);
  startFixLoop(app);
  return { app, bus, port };
}

/** Enables a broad model and rates both models for building and reviewing. */
async function rateModels(app: Scope, agentId: AgentId): Promise<void> {
  const pools = app.resolve(ModelPoolsToken);
  const scores = { testing: 0.8, debugging: 0.8, "code-review": 0.8 };
  for (const patch of [
    { modelId: MODEL_ID, edit: { scores } },
    { modelId: BROAD_MODEL_ID, edit: { enabled: true, tier: "broad", scores } },
  ] as const) {
    const edited = await pools.editModel({ agentId, modelId: patch.modelId }, patch.edit);
    if (!edited.ok) throw new Error(edited.error.code);
  }
}

/** Ends the turns of the session until it has read every Input it was sent. */
async function settleSession(app: Scope, port: ScriptedAcpSessions, id: SessionId): Promise<void> {
  await until(async () => {
    if ((await port.state(id)).ok) port.finishTurn(id);
    const waiting = await app
      .resolve(InputQueueToken)
      .list({ sessionId: id }, { states: ["queued", "delivered"] });
    return waiting.length === 0 && (await sessionStateOf(app, id)) === "idle";
  }, `session ${id} settled`);
}

export const sessionStateOf = async (app: Scope, id: SessionId) =>
  (await sqliteSessionRepository(app.resolve(StoreToken)).find(id))?.state;

/** A change in `build` with unit `form` for a subagent, and an idle main session. */
export async function loopWorld(
  o: Parameters<typeof installUnitsPack>[1] = {},
): Promise<LoopWorld> {
  const sessions = await createWorld();
  const verify = new SwitchableVerify();
  const clock = new ManualClock(new Date("2026-12-20T10:00:00Z"));
  const { app, bus, port } = await start({ sessions, verify, clock });
  const { projectId, agentId } = await seedProject(sessions, app, { command: "pi-acp" });
  await rateModels(app, agentId);
  await installUnitsPack(app, o);
  await useUnitsPack(app, projectId);
  app.resolve(McpOriginToken).set(ORIGIN);
  const world: World = {
    app,
    storePath: sessions.databasePath,
    bus,
    git: sessions.git,
    projectId,
    verify,
    ids: sessions.ids,
    mains: new FakeMainSessions(),
    dispose: async () => {
      await app.dispose();
      await sessions.dispose();
    },
  };
  // `medium` asks for a broad model, so round 4 has a higher tier to climb to.
  const classified = { buildMode: "subagent", difficulty: "medium" } as const;
  const { changeId, unitId } = await formInBuild(world, classified);
  const main = await mainSessionOf(app, changeId);
  if (main === undefined) throw new Error("no main session");
  await settleSession(app, port, main);
  return { ...world, port, sessions, clock, changeId, unitId, main };
}

/**
 * A new container on the store of a disposed one, with a new agent adapter; `beforeRecovery` runs
 * before its pool recovers the sessions.
 */
export async function restartLoop(
  w: LoopWorld,
  beforeRecovery?: (app: Scope) => Promise<void>,
): Promise<LoopWorld> {
  const { app, bus, port } = await start(w);
  await beforeRecovery?.(app);
  app.resolve(McpOriginToken).set(ORIGIN);
  const dispose = async () => {
    await app.dispose();
    await w.sessions.dispose();
  };
  return { ...w, app, bus, port, dispose };
}

export async function dispatchForm(w: LoopWorld): Promise<void> {
  const dispatched = await w.app.resolve(FixLoopToken).dispatchUnit(w.changeId, w.unitId);
  if (!dispatched.ok) throw new Error(dispatched.error.code);
}

/** The implementer's Input with the task of `round`, once the scripted agent has it. */
export async function taskOfRound(w: LoopWorld, round: number) {
  const find = async () => {
    const attempts = await w.app.resolve(FixLoopToken).attempts(w.changeId);
    const attempt = attempts.findLast((a) => a.round === round);
    if (attempt === undefined) return undefined;
    // Recovery gives a session that was starting a successor with the same task.
    const sessions = await subagentsOf(w, "implementer");
    const sessionId = sessions.findLast((s) => s.taskId === attempt.taskId)?.id;
    if (sessionId === undefined) return undefined;
    const tasks = w.port.delivered(sessionId).filter((d) => d.text.includes(`Round: ${round} of `));
    return tasks.length === 0 ? undefined : { taskId: attempt.taskId, sessionId, tasks };
  };
  await until(async () => (await find()) !== undefined, `task of round ${round}`);
  const found = await find();
  if (found === undefined) throw new Error(`no task of round ${round}`);
  return found;
}

/** The implementer commits, reports and ends its turn; the finish then runs. */
export async function reportRound(w: LoopWorld, round: number): Promise<SessionId> {
  const { taskId, sessionId } = await taskOfRound(w, round);
  await commitForm(w, `export const cap = ${round};\n`);
  const reported = await w.app.resolve(FixLoopToken).submitReport(taskId, REPORT);
  if (!reported.ok) throw new Error(reported.error.code);
  w.port.finishTurn(sessionId);
  return sessionId;
}

export async function formOf(w: LoopWorld) {
  const { units } = await w.app.resolve(UnitsToken).listUnits(w.changeId);
  const form = units.find((u) => u.id === w.unitId);
  if (form === undefined) throw new Error("no unit form");
  return form;
}

export const finishesOf = (receipts: readonly Pick<LoopReceipt, "kind" | "round" | "outcome">[]) =>
  receipts.filter((r) => r.kind === "finish").map((r) => [r.round, r.outcome]);

export const buildOf = (w: LoopWorld) =>
  sqliteFixLoopRepository(w.app.resolve(StoreToken)).build(w.unitId);

/** The Inputs of `cls` the session holds, whatever their state. */
export async function inputsOf(w: LoopWorld, id: SessionId, cls: "signal" | "notice") {
  const inputs = await w.app.resolve(InputQueueToken).list({ sessionId: id });
  return inputs.filter((i) => i.class === cls).map((i) => i.text);
}

/** The change's sessions of a subagent role, opening order. */
export async function subagentsOf(w: LoopWorld, role: "implementer" | "reviewer") {
  const repo = sqliteSessionRepository(w.app.resolve(StoreToken));
  const stored = await repo.listBySubject({ kind: "change", id: w.changeId });
  return stored.filter((s) => s.role === role);
}

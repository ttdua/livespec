import type { ChangeId, SessionId, SessionUpdate, ShapingId } from "@livespec/contracts";
import type { InferOutput } from "valibot";
import type { driveChangeSchema, driveSessionSchema } from "../schemas/timeline-seed.ts";
import { mergeChange, unwrap, type StepContext } from "./board-seed-steps.ts";
import { until } from "./bounded-wait.ts";
import type { TimelineSeedPorts } from "./timeline-seed-ports.ts";
import { startTurn } from "./timeline-seed-sessions.ts";

type SessionStep = InferOutput<typeof driveSessionSchema>["updates"][number];
type AgentUpdate = Extract<SessionUpdate, { kind: "message" | "tool-call" }>;

type DrivePorts = Pick<
  TimelineSeedPorts,
  "pool" | "inputs" | "agent" | "ids" | "tick" | "sessions"
>;

/** Sends one update of the agent and waits until its activity is stored. */
export async function emitUpdate(
  ports: DrivePorts,
  id: SessionId,
  update: AgentUpdate,
): Promise<void> {
  const versionOf = async () => (await ports.pool.session(id))?.activityVersion ?? 0;
  const before = await versionOf();
  await ports.tick();
  ports.agent.emit(id, update);
  await until(`activity of session ${id}`, async () => (await versionOf()) > before);
}

/** Ends the running turn; a queued Input may start the next one at once. */
export async function finishTurn(ports: DrivePorts, id: SessionId): Promise<void> {
  const warmUntil = async () => (await ports.sessions.find(id))?.warmUntil?.getTime();
  const before = await warmUntil();
  await ports.tick();
  ports.agent.finishTurn(id);
  await until(`the end of a turn of session ${id}`, async () => (await warmUntil()) !== before);
}

/** Acknowledges the oldest instruction the session has not acknowledged, as its agent would. */
async function acknowledge(ports: DrivePorts, id: SessionId, line: string): Promise<void> {
  await ports.tick();
  unwrap(await ports.inputs.acknowledgeNext(id, line));
}

/** Runs the steps on the scripted agent of a seeded session, each stored before the next. */
export async function driveSessionOn(
  ports: DrivePorts,
  id: SessionId,
  steps: readonly SessionStep[],
): Promise<void> {
  for (const step of steps) {
    if (step.kind === "start-turn") await startTurn(ports, id, "Go on");
    else if (step.kind === "finish-turn") await finishTurn(ports, id);
    else if (step.kind === "acknowledge") await acknowledge(ports, id, step.line);
    else await emitUpdate(ports, id, step);
  }
}

type ChangeStep = InferOutput<typeof driveChangeSchema>["to"];

/** Moves a started change on by one phase, or through the rest of its phases and merges it. */
export async function driveChangeOn(
  ports: StepContext["ports"] & Pick<TimelineSeedPorts, "tick">,
  id: ChangeId,
  to: ChangeStep,
): Promise<void> {
  const { projectId } = unwrap(await ports.changes.get(id));
  await ports.tick();
  if (to === "merge") {
    await mergeChange({ ports, projectId, scenario: "timeline" }, id);
    return;
  }
  ports.gates.approve(id);
  unwrap(await ports.changes.nextPhase(id, "agent"));
}

/** Records a progress note of the Shaping's agent. */
export async function driveShapingOn(
  ports: Pick<TimelineSeedPorts, "shapings" | "tick">,
  id: ShapingId,
  progress: string,
): Promise<void> {
  await ports.tick();
  unwrap(await ports.shapings.recordProgress(id, progress, "agent"));
}

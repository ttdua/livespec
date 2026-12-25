import type { ChangeId, ProjectId, SessionId } from "@livespec/contracts";
import type { OpenSessionRequest } from "@livespec/session-pool/server";
import { unwrap } from "./board-seed-steps.ts";
import { until } from "./bounded-wait.ts";
import { fixtureWorktree } from "./fixture-sessions.ts";
import { FIXTURE_AGENT_ID } from "./timeline-cleanup.ts";
import type { TimelineSeedPorts } from "./timeline-seed-ports.ts";

/** Priced by `restoreFixturePricing`, so the turns of the seeded sessions cost 0 and not "unknown". */
export const SESSION_MODEL_ID = "fixture-a/m1";

type SessionPorts = Pick<TimelineSeedPorts, "sessions" | "clock" | "ids" | "tick">;

type SubagentWork = Extract<
  OpenSessionRequest["work"],
  { kind: "scout" | "implementer" | "reviewer" }
>;

/** Stores a pending subagent session of a change, as opening it would; returns its id. */
export async function addSubagent(
  ports: SessionPorts,
  projectId: ProjectId,
  changeId: ChangeId,
  work: SubagentWork,
): Promise<SessionId> {
  await ports.tick();
  const id = ports.ids.next("session");
  await ports.sessions.insert({
    id,
    projectId,
    subject: { kind: "change", id: changeId },
    role: work.kind,
    generation: null,
    taskId: `fixture:${id}`,
    cwd: fixtureWorktree(changeId),
    work,
    phaseKind: "build",
    pack: null,
    priority: "normal",
    paused: false,
    createdAt: ports.clock.now(),
  });
  return id;
}

/** Gives the session the fixture agent, as a launch would. */
async function setAgent(ports: SessionPorts, id: SessionId): Promise<void> {
  await ports.sessions.setLaunch(id, {
    agentId: FIXTURE_AGENT_ID,
    modelId: SESSION_MODEL_ID,
    effort: "high",
    agentSessionId: `agent-${id}`,
    decisionId: null,
  });
}

/** Stores the session as launched and idle; the pool runs it after `recover`. */
export async function storeIdle(ports: SessionPorts, id: SessionId): Promise<void> {
  await setAgent(ports, id);
  await ports.sessions.setState(id, "idle");
}

/** Stores the session as launched and ended. */
export async function storeEnded(
  ports: SessionPorts,
  id: SessionId,
  state: "closed" | "failed",
): Promise<void> {
  await setAgent(ports, id);
  await ports.tick();
  await ports.sessions.setState(id, state, { endedAt: ports.clock.now(), endReason: state });
}

type TurnPorts = Pick<TimelineSeedPorts, "pool" | "inputs" | "agent" | "ids" | "tick">;

async function stateOf(ports: Pick<TurnPorts, "pool">, id: SessionId) {
  return (await ports.pool.session(id))?.state;
}

/** Ends turns until the session is idle and its agent has read every Input. */
export async function readInputs(ports: TurnPorts, id: SessionId): Promise<void> {
  await until(`session ${id} at rest`, async () => {
    const state = await stateOf(ports, id);
    if (state === "running") ports.agent.finishTurn(id);
    if (state !== "idle") return false;
    const unread = await ports.inputs.list({ sessionId: id }, { states: ["queued", "delivered"] });
    return unread.length === 0;
  });
}

/** Gives the session an instruction and waits until its turn has taken it; joins a running turn. */
export async function startTurn(ports: TurnPorts, id: SessionId, text: string): Promise<void> {
  const session = await ports.pool.session(id);
  if (session === undefined) throw new Error(`fixture: no session ${id}`);
  const taken = session.state === "running" ? ["delivered", "read"] : ["read"];
  await ports.tick();
  const input = unwrap(
    await ports.pool.enqueue(id, {
      projectId: session.projectId,
      class: "instruction",
      text,
      idempotencyKey: `fixture:turn:${ports.ids.next("event")}`,
    }),
  );
  await until(`a turn of session ${id}`, async () => {
    const stored = unwrap(await ports.inputs.get(input.id));
    return taken.includes(stored.state) && (await stateOf(ports, id)) === "running";
  });
}

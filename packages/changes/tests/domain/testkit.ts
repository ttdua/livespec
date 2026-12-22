import { idOf, type ChangeId, type DomainEvent } from "@livespec/contracts";
import type { Change, ChangeState, Flow, PackPin } from "../../src/domain/change.ts";
import type { Facts } from "../../src/domain/decision.ts";

/** Test helpers for the decision tests; not exported from the package. */
export const PIN: PackPin = { packId: "agent-skills", versionId: "v2", number: 2 };

export const FLOW: Flow = {
  changeIterations: 3,
  phases: [
    { id: "define", kind: "specify", gate: "human", checks: [] },
    { id: "plan", kind: "plan", gate: "escalating", checks: [] },
    { id: "build", kind: "build", gate: "self", checks: [] },
    { id: "review", kind: "review", gate: "self", checks: [] },
    { id: "ship", kind: "ship", gate: "human", checks: [] },
  ],
};

export const cid = (raw: string): ChangeId => idOf("change", raw);

export const NOW = new Date(Date.UTC(2026, 11, 20, 10));

export function facts(actor: Facts["actor"] = "user"): Facts {
  let n = 0;
  return { now: NOW, actor, eventId: () => idOf("event", `e-${++n}`) };
}

export const types = (events: readonly DomainEvent[]): string[] => events.map((e) => e.type);

export function notStarted(over: Partial<Change> = {}): Change {
  return {
    id: cid("c1"),
    projectId: idOf("project", "p1"),
    name: "rate-limit",
    createdAt: new Date(0),
    priority: "normal",
    dependsOn: [],
    context: { summary: "s", references: [], notes: [] },
    state: { stage: "not-started" },
    version: 1,
    ...over,
  };
}

/** A started state that lost its main session. */
export function withoutMainSession(change: Change): Extract<ChangeState, { stage: "started" }> {
  if (change.state.stage !== "started") throw new Error("expected a started change");
  const { mainSession: _dropped, ...rest } = change.state;
  return rest;
}

export function startedAt(
  phaseId: string,
  over: {
    iterations?: Record<string, number>;
    state?: Partial<Extract<ChangeState, { stage: "started" }>>;
    change?: Partial<Change>;
  } = {},
): Change {
  const phase = FLOW.phases.find((p) => p.id === phaseId);
  if (phase === undefined) throw new Error(`unknown phase in the test flow: ${phaseId}`);
  return notStarted({
    state: {
      stage: "started",
      pin: PIN,
      phase: { phaseId, kind: phase.kind, iteration: over.iterations?.[phaseId] ?? 1 },
      paused: false,
      mainSession: idOf("session", "s-1"),
      sessionGeneration: 1,
      startedAt: new Date(Date.UTC(2026, 11, 1)),
      changeIterations: 0,
      leftPlan: false,
      phaseIterations: over.iterations ?? { [phaseId]: 1 },
      ...over.state,
    },
    ...over.change,
  });
}

export function closedMerged(): Change {
  return notStarted({
    state: { stage: "closed", outcome: { kind: "merged", sha: "abc" }, closedAt: NOW },
  });
}

export function closedAbandoned(): Change {
  return notStarted({ state: { stage: "closed", outcome: { kind: "abandoned" }, closedAt: NOW } });
}

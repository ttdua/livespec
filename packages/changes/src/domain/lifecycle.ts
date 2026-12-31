import { ok, type ChangeId, type Priority, type SessionId } from "@livespec/contracts";
import type { Change, ChangeState, Flow, PackPin, ProgressMark } from "./change.ts";
import { findCycle } from "./dependencies.ts";
import {
  advance,
  makeEvent,
  makeStep,
  noop,
  refuse,
  requireOpen,
  requireStarted,
  type Decision,
  type Facts,
} from "./decision.ts";

type StartedState = Extract<ChangeState, { stage: "started" }>;

export type StartInput = Readonly<{
  pin: PackPin;
  flow: Flow;
  dependencyBlock: "start" | "build";
  unmerged: readonly ChangeId[];
}>;

const subject = (change: Change) => ({ changeId: change.id });

/** The refusal of a Start by `actor` that needs no pack or project facts. */
export function startableRefusal(change: Change, actor: Facts["actor"]): Decision | undefined {
  if (actor !== "user") return refuse("actor-not-allowed", "only the user starts a change");
  if (change.state.stage === "started") return refuse("change-started", "the change is started");
  if (change.state.stage === "closed") return refuse("change-closed", "the change is closed");
  return undefined;
}

function startRefusal(change: Change, input: StartInput, f: Facts): Decision | undefined {
  const refused = startableRefusal(change, f.actor);
  if (refused) return refused;
  if (input.flow.phases.length === 0) {
    return refuse("pack-not-installed", "the pinned flow has no phase");
  }
  if (input.dependencyBlock === "start" && input.unmerged.length > 0) {
    return refuse("dependencies-not-merged", "dependencies are not merged", {
      dependencies: input.unmerged,
    });
  }
  return undefined;
}

export function decideStart(change: Change, input: StartInput, f: Facts): Decision {
  const refused = startRefusal(change, input, f);
  if (refused) return refused;
  const [first] = input.flow.phases;
  if (first === undefined) return refuse("pack-not-installed", "the pinned flow has no phase");
  const state: StartedState = {
    stage: "started",
    pin: input.pin,
    phase: { phaseId: first.id, kind: first.kind, iteration: 1 },
    paused: false,
    mainSessionOpened: false,
    startedAt: f.now,
    changeIterations: 0,
    leftPlan: false,
    phaseIterations: { [first.id]: 1 },
  };
  const next = advance(change, { state });
  const entered = { phaseId: first.id, phaseKind: first.kind, iteration: 1 };
  return ok({
    change: next,
    steps: [
      makeStep(change, "started", f),
      makeStep(change, "phase-entered", f, {
        phaseId: first.id,
        phaseKind: first.kind,
        iteration: 1,
      }),
    ],
    events: [
      makeEvent(f, change, "change.started", subject(change)),
      makeEvent(f, change, "change.phase-entered", {
        changeId: change.id,
        phaseId: entered.phaseId,
        phaseKind: entered.phaseKind,
      }),
    ],
  });
}

function setPaused(change: Change, paused: boolean, f: Facts): Decision {
  const started = requireStarted(change);
  if (!started.ok) return started;
  if (started.value.paused === paused) return noop(change);
  const kind = paused ? "paused" : "resumed";
  return ok({
    change: advance(change, { state: { ...started.value, paused } }),
    steps: [makeStep(change, kind, f)],
    events: [makeEvent(f, change, paused ? "change.paused" : "change.resumed", subject(change))],
  });
}

export const decidePause = (change: Change, f: Facts): Decision => setPaused(change, true, f);
export const decideResume = (change: Change, f: Facts): Decision => setPaused(change, false, f);

export function decideInterrupt(change: Change, f: Facts): Decision {
  const started = requireStarted(change);
  if (!started.ok) return started;
  if (!started.value.mainSessionOpened)
    return refuse("no-main-session", "the change has no main session");
  return ok({
    change,
    steps: [makeStep(change, "interrupted", f)],
    events: [makeEvent(f, change, "change.interrupted", subject(change))],
  });
}

/**
 * A progress row with the trimmed text for the current phase iteration; the change stays as it is,
 * paused or not. Blank text is `invalid-change`.
 */
export function decideProgress(
  change: Change,
  report: Readonly<{ text: string; mark: ProgressMark }>,
  f: Facts,
): Decision {
  const started = requireStarted(change);
  if (!started.ok) return started;
  const text = report.text.trim();
  if (text === "") {
    return refuse("invalid-change", "the progress text is empty", {
      issues: [{ path: "text", message: "must not be empty" }],
    });
  }
  const { phaseId, kind, iteration } = started.value.phase;
  const row = {
    phaseId,
    phaseKind: kind,
    iteration,
    reason: text,
    detail: report.mark,
  };
  return ok({
    change,
    steps: [makeStep(change, "progress", f, row)],
    events: [
      makeEvent(f, change, "change.step-recorded", { changeId: change.id, step: "progress" }),
    ],
  });
}

export function decideAbandon(change: Change, f: Facts): Decision {
  const open = requireOpen(change);
  if (!open.ok) return open;
  const started = open.value.stage === "started" ? open.value : undefined;
  const state: ChangeState = {
    stage: "closed",
    outcome: { kind: "abandoned" },
    closedAt: f.now,
    ...(started && { pin: started.pin, phase: started.phase, startedAt: started.startedAt }),
  };
  return ok({
    change: advance(change, { state }),
    steps: [makeStep(change, "abandoned", f)],
    events: [makeEvent(f, change, "change.abandoned", subject(change))],
  });
}

export function decideAppendContext(change: Change, note: string, f: Facts): Decision {
  if (change.state.stage === "started") return refuse("change-started", "the change is started");
  if (change.state.stage === "closed") return refuse("change-closed", "the change is closed");
  if (note.trim() === "") {
    return refuse("invalid-change", "the note is empty", {
      issues: [{ path: "note", message: "must not be empty" }],
    });
  }
  const context = { ...change.context, notes: [...change.context.notes, note] };
  return ok({
    change: advance(change, { context }),
    steps: [makeStep(change, "context-amended", f)],
    events: [
      makeEvent(f, change, "change.step-recorded", {
        changeId: change.id,
        step: "context-amended",
      }),
    ],
  });
}

export function decidePriority(change: Change, priority: Priority, f: Facts): Decision {
  const open = requireOpen(change);
  if (!open.ok) return open;
  if (change.priority === priority) return noop(change);
  return ok({
    change: advance(change, { priority }),
    steps: [makeStep(change, "priority-changed", f, { detail: priority })],
    events: [makeEvent(f, change, "change.priority-changed", { changeId: change.id, priority })],
  });
}

const sameList = (a: readonly ChangeId[], b: readonly ChangeId[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);

export function decideDependencies(
  change: Change,
  ids: readonly ChangeId[],
  graph: ReadonlyMap<ChangeId, readonly ChangeId[]>,
  f: Facts,
): Decision {
  const open = requireOpen(change);
  if (!open.ok) return open;
  if (sameList(change.dependsOn, ids)) return noop(change);
  const cycle = findCycle(change.id, ids, graph);
  if (cycle) return refuse("dependency-cycle", "the dependencies form a cycle", { cycle });
  return ok({
    change: advance(change, { dependsOn: ids }),
    steps: [makeStep(change, "dependencies-changed", f)],
    events: [
      makeEvent(f, change, "change.dependencies-changed", { changeId: change.id, dependsOn: ids }),
    ],
  });
}

export function decideSessionOpened(change: Change, f: Facts): Decision {
  const started = requireStarted(change);
  if (!started.ok) return started;
  if (started.value.mainSessionOpened) return noop(change);
  return ok({
    change: advance(change, { state: { ...started.value, mainSessionOpened: true } }),
    steps: [makeStep(change, "session-opened", f)],
    events: [
      makeEvent(f, change, "change.step-recorded", { changeId: change.id, step: "session-opened" }),
    ],
  });
}

export function decideSessionReplaced(change: Change, session: SessionId, f: Facts): Decision {
  const started = requireStarted(change);
  if (!started.ok) return started;
  if (!started.value.mainSessionOpened)
    return refuse("no-main-session", "the change has no main session");
  return ok({
    change: advance(change, {}),
    steps: [makeStep(change, "session-replaced", f)],
    events: [
      makeEvent(f, change, "change.session-replaced", { changeId: change.id, sessionId: session }),
    ],
  });
}

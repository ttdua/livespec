import {
  domainError,
  err,
  ok,
  type ChangeId,
  type SessionId,
  type Span,
} from "@livespec/contracts";
import type { Actor, Change, ContextPackage } from "../domain/change.ts";
import { refuse, requireStarted } from "../domain/decision.ts";
import {
  decideSessionOpened,
  decideSessionReplaced,
  decideStart,
  startableRefusal,
  type StartInput,
} from "../domain/lifecycle.ts";
import type { IncomingFinding } from "./ports.ts";
import { readRepo, type ChangesServiceDeps } from "./deps.ts";
import { pinnedFlow, projectRules, unmergedDependencies } from "./gather-exit-facts.ts";
import { deliverPhaseEntry } from "./phase-entry.ts";
import { attempt, logPortFailure, mainSessionOf } from "./port-effects.ts";
import { fromDecision, noFacts, notFound, runCommand, type ChangeResult } from "./run-command.ts";

const unavailable = (): ChangeResult<never> =>
  err(domainError("session-unavailable", "the main session is unavailable"));

export const contextKey = (id: ChangeId) => `change:${id}:context`;

/** The context package as the text of the main session's first instruction. */
export function contextText(context: ContextPackage): string {
  const list = (title: string, items: readonly string[]) =>
    items.length === 0 ? [] : [`## ${title}`, ...items.map((item) => `- ${item}`)];
  return [
    "# Change context",
    context.summary,
    ...list("References", context.references),
    ...list("Notes", context.notes),
  ].join("\n\n");
}

/** The `## Incoming findings` section appended to the context; empty when there are none. */
export function incomingText(findings: readonly IncomingFinding[]): string {
  if (findings.length === 0) return "";
  const lines = findings.map(
    (f) =>
      `- ${f.title} [${f.severity}] at ${f.location} (from change ${f.originChangeId}, ${f.findingId}): ${f.reason}\n  Evidence: ${f.evidence}\n  Fix: ${f.fix}`,
  );
  return ["## Incoming findings", ...lines].join("\n\n");
}

async function gatherStart(
  deps: ChangesServiceDeps,
  change: Change,
  actor: Actor,
): Promise<ChangeResult<StartInput>> {
  const early = startableRefusal(change, actor);
  if (early !== undefined && !early.ok) return early;
  const pin = await deps.flows.pin(change.projectId);
  if (!pin.ok) return pin;
  const flow = await pinnedFlow(deps, pin.value.versionId);
  if (!flow.ok) return flow;
  const rules = await projectRules(deps, change);
  if (!rules.ok) return rules;
  return ok({
    pin: pin.value,
    flow: flow.value,
    dependencyBlock: rules.value.dependencyBlock,
    unmerged: await unmergedDependencies(deps, change),
  });
}

/** Second unit of Start: stores the session, keeping one another call stored first. */
async function storeSession(
  deps: ChangesServiceDeps,
  span: Span,
  id: ChangeId,
  session: SessionId,
) {
  const ran = await runCommand(deps, span, id, {
    actor: "application",
    gather: noFacts,
    decide: (change, _facts, { f }) => fromDecision(decideSessionOpened(change, session, f)),
  });
  return ran.result;
}

/** Reads the incoming findings; a throw is logged and returns undefined so Start stays committed. */
async function incomingOf(deps: ChangesServiceDeps, change: Change) {
  try {
    return await deps.incoming.of(change.id);
  } catch {
    logPortFailure(deps, "IncomingFindings.of", change, "incoming-threw");
    return undefined;
  }
}

async function deliverContext(deps: ChangesServiceDeps, change: Change, session: SessionId) {
  const incoming = await incomingOf(deps, change);
  if (incoming === undefined) return unavailable();
  const section = incomingText(incoming);
  const text =
    section === "" ? contextText(change.context) : `${contextText(change.context)}\n\n${section}`;
  const enqueued = await attempt(
    () =>
      deps.inputs.enqueue({
        projectId: change.projectId,
        sessionId: session,
        key: contextKey(change.id),
        text,
      }),
    "enqueue-threw",
  );
  if (enqueued.ok) return ok(change);
  logPortFailure(deps, "InputSink.enqueue", change, enqueued.error.code);
  return unavailable();
}

/** True when the change never moved: one `phase-entered` row and no return. */
async function atStartPosition(deps: ChangesServiceDeps, id: ChangeId): Promise<boolean> {
  const steps = await readRepo(deps).timeline(id);
  const entered = steps.filter((s) => s.kind === "phase-entered").length;
  return entered === 1 && !steps.some((s) => s.kind === "phase-returned");
}

/**
 * Opens (idempotently per generation) and stores the main session, then delivers the context and
 * the current phase entry (a milestone unless the change is still at its Start position).
 */
async function openAndDeliver(
  deps: ChangesServiceDeps,
  span: Span,
  change: Change,
  atStart: boolean,
): Promise<ChangeResult<Change>> {
  const state = requireStarted(change);
  if (!state.ok) return state;
  let current = change;
  if (state.value.mainSession === undefined) {
    const opened = await deps.sessions.open({
      projectId: change.projectId,
      changeId: change.id,
      generation: state.value.sessionGeneration,
    });
    if (!opened.ok) {
      logPortFailure(deps, "MainSessions.open", change, opened.error.code);
      return unavailable();
    }
    const stored = await storeSession(deps, span, change.id, opened.value);
    if (!stored.ok) return stored;
    current = stored.value;
  }
  const session = mainSessionOf(current);
  if (session === undefined) return unavailable();
  const context = await deliverContext(deps, current, session);
  if (!context.ok) return context;
  const entry = await deliverPhaseEntry(deps, current, { milestone: !atStart });
  return entry.ok ? context : unavailable();
}

export async function start(deps: ChangesServiceDeps, span: Span, id: ChangeId, actor: Actor) {
  const ran = await runCommand<StartInput, Change>(deps, span, id, {
    actor,
    gather: (change) => gatherStart(deps, change, actor),
    decide: (change, input, { f }) => fromDecision(decideStart(change, input, f)),
  });
  if (!ran.result.ok) return ran.result;
  const delivered = await openAndDeliver(deps, span, ran.result.value, true);
  if (delivered.ok) return delivered;
  // Start committed; the session is retried by ensureMainSession.
  const latest = await readRepo(deps).get(id);
  return ok(latest ?? ran.result.value);
}

export async function ensureMainSession(deps: ChangesServiceDeps, span: Span, id: ChangeId) {
  const change = await readRepo(deps).get(id);
  if (change === undefined) return notFound(id);
  span.setAttribute("project.id", change.projectId);
  return openAndDeliver(deps, span, change, await atStartPosition(deps, id));
}

function replaceable(change: Change) {
  const state = requireStarted(change);
  if (!state.ok) return state;
  const from = state.value.mainSession;
  if (from === undefined) return refuse("no-main-session", "the change has no main session");
  return ok({ from, generation: state.value.sessionGeneration + 1 });
}

export async function replaceMainSession(
  deps: ChangesServiceDeps,
  span: Span,
  id: ChangeId,
  actor: Actor,
) {
  const read = await readRepo(deps).get(id);
  if (read === undefined) return notFound(id);
  span.setAttribute("project.id", read.projectId);
  const slot = replaceable(read);
  if (!slot.ok) return slot;
  const replaced = await deps.sessions.replace({ changeId: id, ...slot.value });
  if (!replaced.ok) {
    logPortFailure(deps, "MainSessions.replace", read, replaced.error.code);
    return unavailable();
  }
  const ran = await runCommand(deps, span, id, {
    actor,
    gather: noFacts,
    decide: (change, _facts, { f }) =>
      fromDecision(decideSessionReplaced(change, replaced.value, f)),
  });
  return ran.result;
}

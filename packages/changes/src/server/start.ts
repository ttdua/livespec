import { domainError, err, ok, type ChangeId, type Span } from "@livespec/contracts";
import type { Actor, Change } from "../domain/change.ts";
import { refuse, requireStarted } from "../domain/decision.ts";
import {
  decideSessionOpened,
  decideSessionReplaced,
  decideStart,
  startableRefusal,
  type StartInput,
} from "../domain/lifecycle.ts";
import type { BriefMainSession } from "./brief-main-session.ts";
import { readRepo, type ChangesServiceDeps } from "./deps.ts";
import { pinnedFlow, projectRules, unmergedDependencies } from "./gather-exit-facts.ts";
import { logPortFailure } from "./port-effects.ts";
import type { Replaced } from "./ports.ts";
import { fromDecision, noFacts, notFound, runCommand, type ChangeResult } from "./run-command.ts";

export type SessionDeps = ChangesServiceDeps & { readonly brief: BriefMainSession };

const unavailable = (): ChangeResult<never> =>
  err(domainError("session-unavailable", "the main session is unavailable"));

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
    unmerged: await unmergedDependencies(readRepo(deps), change),
  });
}

/** Second unit of Start: records that the session was opened, once. */
async function recordOpened(deps: ChangesServiceDeps, span: Span, id: ChangeId) {
  const ran = await runCommand(deps, span, id, {
    actor: "application",
    gather: noFacts,
    decide: (change, _facts, { f }) => fromDecision(decideSessionOpened(change, f)),
  });
  return ran.result;
}

/** Opens and records the main session unless that was done, then briefs the current one. */
export async function openAndBrief(
  deps: SessionDeps,
  span: Span,
  change: Change,
): Promise<ChangeResult<Change>> {
  const state = requireStarted(change);
  if (!state.ok) return state;
  let current = change;
  if (!state.value.mainSessionOpened) {
    const opened = await deps.sessions.open({ projectId: change.projectId, changeId: change.id });
    if (!opened.ok) {
      logPortFailure(deps, "MainSessions.open", change, opened.error.code);
      return unavailable();
    }
    const stored = await recordOpened(deps, span, change.id);
    if (!stored.ok) return stored;
    current = stored.value;
  }
  const briefed = await deps.brief(change.id);
  return briefed.ok ? ok(current) : briefed;
}

/** Commits Start, then opens and briefs the main session; a failure there leaves Start committed. */
export async function start(deps: SessionDeps, span: Span, id: ChangeId, actor: Actor) {
  const ran = await runCommand<StartInput, Change>(deps, span, id, {
    actor,
    gather: (change) => gatherStart(deps, change, actor),
    decide: (change, input, { f }) => fromDecision(decideStart(change, input, f)),
  });
  if (!ran.result.ok) return ran.result;
  const delivered = await openAndBrief(deps, span, ran.result.value);
  if (delivered.ok) return delivered;
  const latest = await readRepo(deps).get(id);
  return ok(latest ?? ran.result.value);
}

export async function ensureMainSession(deps: SessionDeps, span: Span, id: ChangeId) {
  const change = await readRepo(deps).get(id);
  if (change === undefined) return notFound(id);
  span.setAttribute("project.id", change.projectId);
  return openAndBrief(deps, span, change);
}

function replaceable(change: Change) {
  const state = requireStarted(change);
  if (!state.ok) return state;
  if (!state.value.mainSessionOpened) {
    return refuse("no-main-session", "the change has no main session");
  }
  return ok(undefined);
}

/**
 * Briefs the session a replacement answered and records its row, only when it took over from
 * another. A failed briefing is logged and leaves the row to be recorded; `undefined` without a row.
 */
export async function briefReplacement(
  deps: SessionDeps,
  span: Span,
  id: ChangeId,
  actor: Actor,
  { session, replaced }: Replaced,
): Promise<ChangeResult<Change> | undefined> {
  await deps.brief(id);
  if (!replaced) return undefined;
  const ran = await runCommand(deps, span, id, {
    actor,
    gather: noFacts,
    decide: (change, _facts, { f }) => fromDecision(decideSessionReplaced(change, session, f)),
  });
  return ran.result;
}

/** Replaces the main session as the user asked; a failed briefing does not fail the call. */
export async function replaceMainSession(
  deps: SessionDeps,
  span: Span,
  id: ChangeId,
  actor: Actor,
): Promise<ChangeResult<Change>> {
  const read = await readRepo(deps).get(id);
  if (read === undefined) return notFound(id);
  span.setAttribute("project.id", read.projectId);
  const checked = replaceable(read);
  if (!checked.ok) return checked;
  const replaced = await deps.sessions.replace(id);
  if (!replaced.ok) {
    logPortFailure(deps, "MainSessions.replace", read, replaced.error.code);
    return unavailable();
  }
  const recorded = await briefReplacement(deps, span, id, actor, replaced.value);
  return recorded ?? ok((await readRepo(deps).get(id)) ?? read);
}

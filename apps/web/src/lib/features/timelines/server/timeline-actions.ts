import type { Change, ChangesService } from "@livespec/changes";
import {
  domainError,
  err,
  ok,
  parseId,
  type Async,
  type ChangeId,
  type DomainError,
  type Result,
  type ShapingId,
} from "@livespec/contracts";
import type { SessionPool, ShapingSessions } from "@livespec/session-pool/server";
import type { ShapingsService } from "@livespec/shapings";
import { hasOpenShapingSession, isSubagent, type ActionId, type TimelineRef } from "../domain.ts";

type ActionErrorCode = "not-found" | "refused";

/** What the user does in a timeline dialog; a refusal carries the reason to show. */
export type TimelineActions = {
  /** The same action on the same item, sent again while it runs, joins it and runs once. */
  run(ref: TimelineRef, action: ActionId): Async<void, ActionErrorCode>;
  /**
   * Closes a subagent session, also one that has ended already; answers the change or Shaping it
   * works for. Main and Shaping sessions are refused.
   */
  stop(sessionId: string): Async<TimelineRef, ActionErrorCode>;
};

export type TimelineActionsDeps = {
  changes: Pick<
    ChangesService,
    | "get"
    | "mainSession"
    | "pause"
    | "resume"
    | "interrupt"
    | "replaceMainSession"
    | "ensureMainSession"
  >;
  shapings: Pick<ShapingsService, "get">;
  pool: Pick<SessionPool, "session" | "listSessions" | "close">;
  shapingSessions: Pick<ShapingSessions, "ensure">;
};

type Refusal = Result<never, DomainError<ActionErrorCode>>;

const notFound = (message: string): Refusal => err(domainError("not-found", message));
const refused = (message: string): Refusal => err(domainError("refused", message));

/** The answer of a changes command, keeping the message of its refusal. */
const answerOf = (
  done: Awaited<ReturnType<ChangesService["pause"]>>,
): Result<void, DomainError<ActionErrorCode>> => {
  if (done.ok) return ok(undefined);
  const { code, message } = done.error;
  return code === "change-not-found" ? notFound(message) : refused(message);
};

const hasMainSession = ({ state }: Change): boolean =>
  state.stage === "started" && state.mainSessionOpened;

async function interruptChange(
  { changes, pool }: TimelineActionsDeps,
  change: Change,
): Async<void, ActionErrorCode> {
  const main = hasMainSession(change) ? await changes.mainSession(change.id) : undefined;
  const session = main === undefined ? undefined : await pool.session(main);
  if (change.state.stage === "started" && session?.state !== "running") {
    return refused("the main session runs no turn");
  }
  return answerOf(await changes.interrupt(change.id, "user"));
}

async function runOnChange(
  deps: TimelineActionsDeps,
  id: ChangeId,
  action: ActionId,
): Async<void, ActionErrorCode> {
  const { changes } = deps;
  if (action === "pause") return answerOf(await changes.pause(id, "user"));
  if (action === "resume") return answerOf(await changes.resume(id, "user"));
  const found = await changes.get(id);
  if (!found.ok) return notFound(found.error.message);
  if (action === "interrupt") return interruptChange(deps, found.value);
  return answerOf(
    hasMainSession(found.value)
      ? await changes.replaceMainSession(id, "user")
      : await changes.ensureMainSession(id),
  );
}

/**
 * Opens the next session. `ensure` also answers `none` for a session it stored but could not hand
 * over to; asked again, it finds that session and queues its context.
 */
async function openShapingSession(
  { shapingSessions, pool }: Pick<TimelineActionsDeps, "shapingSessions" | "pool">,
  shapingId: ShapingId,
): Promise<"opened" | "live" | "none"> {
  const outcome = await shapingSessions.ensure(shapingId, { retry: true });
  if (outcome !== "none") return outcome;
  if (!hasOpenShapingSession(await pool.listSessions({ shapingId }))) return "none";
  const again = await shapingSessions.ensure(shapingId, { retry: true });
  return again === "live" ? "opened" : again;
}

async function runOnShaping(
  deps: TimelineActionsDeps,
  id: ShapingId,
  action: ActionId,
): Async<void, ActionErrorCode> {
  const found = await deps.shapings.get(id);
  if (!found.ok) return notFound(found.error.message);
  if (action !== "new-session") return refused("a Shaping has no such action");
  if (found.value.state.stage !== "active") return refused("the Shaping is not active");
  const outcome = await openShapingSession(deps, id);
  if (outcome === "live") return refused("the Shaping already has a session");
  return outcome === "opened" ? ok(undefined) : refused("no session could be opened");
}

async function runAction(
  deps: TimelineActionsDeps,
  ref: TimelineRef,
  action: ActionId,
): Async<void, ActionErrorCode> {
  if (ref.kind === "change") {
    const id = parseId("change", ref.id);
    return id.ok ? runOnChange(deps, id.value, action) : notFound("change not found");
  }
  const id = parseId("shaping", ref.id);
  return id.ok ? runOnShaping(deps, id.value, action) : notFound("Shaping not found");
}

async function stopSubagent(
  { pool }: TimelineActionsDeps,
  raw: string,
): Async<TimelineRef, ActionErrorCode> {
  const id = parseId("session", raw);
  const session = id.ok ? await pool.session(id.value) : undefined;
  if (session === undefined) return notFound("session not found");
  if (!isSubagent(session)) return refused(`a ${session.role} session cannot be stopped`);
  const closed = await pool.close(session.id);
  if (!closed.ok) return notFound(closed.error.message);
  return ok({ kind: session.subject.kind, id: session.subject.id });
}

/** The actions of the dialogs, run as the user; each decides again on the state it finds. */
export function createTimelineActions(deps: TimelineActionsDeps): TimelineActions {
  const running = new Map<string, Async<void, ActionErrorCode>>();
  return {
    run(ref, action) {
      const key = `${ref.kind}:${ref.id}:${action}`;
      const current = running.get(key);
      if (current !== undefined) return current;
      const started = runAction(deps, ref, action).finally(() => {
        running.delete(key);
      });
      running.set(key, started);
      return started;
    },
    stop: (sessionId) => stopSubagent(deps, sessionId),
  };
}

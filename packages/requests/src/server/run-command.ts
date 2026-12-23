import { domainError, err, ok, type RequestId, type Result, type Span } from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import { transact } from "@livespec/store";
import type { Decision, Outcome, PlannedInput } from "../domain/decision.ts";
import type { Request, RequestError, ThreadMessage } from "../domain/request.ts";
import { factsOf, readRepo, unitRepo, type RequestUnit, type RequestsServiceDeps } from "./deps.ts";
import { clearDraft } from "./draft.ts";
import { inputEffect } from "./input-effect.ts";
import type { RequestRepository } from "./ports.ts";

export type RequestResult<V> = Result<V, RequestError>;

/** A committed outcome and the thread message it stored, if any. */
export type Committed = Readonly<{ outcome: Outcome; message?: ThreadMessage }>;

export type Command<F> = Readonly<{
  /** Port facts read outside any unit (the store has one connection). */
  gather(request: Request): Promise<RequestResult<F>>;
  /** Pure decision on the request reloaded inside the unit. */
  decide(request: Request, facts: F, f: ReturnType<typeof factsOf>): Decision;
}>;

export const notFound = (id: RequestId): Result<never, RequestError> =>
  err(domainError("request-not-found", `request ${id} not found`, { requestId: id }));

export const noFacts = async (): Promise<RequestResult<undefined>> => ok(undefined);

/** A message Input key gets the stored message's `seq`. */
const keyed = (input: PlannedInput, message: ThreadMessage | undefined): PlannedInput =>
  message === undefined ? input : { ...input, key: `${input.key}:${message.seq}` };

/**
 * Writes a decided outcome in the unit, with one outbox effect per planned Input; the stored
 * message carries its `seq`.
 */
export async function writeOutcome(
  repo: RequestRepository,
  uow: RequestUnit,
  before: Request,
  outcome: Outcome,
): Promise<ThreadMessage | undefined> {
  const next = outcome.request;
  // The unit runs under BEGIN IMMEDIATE after the version check, so this cannot race.
  if (next.version !== before.version && !(await repo.save(next, before.version))) {
    throw new Error(`request ${before.id} changed inside its unit`);
  }
  for (const round of outcome.rounds) await repo.putRound(next.id, round);
  const message =
    outcome.message === undefined ? undefined : await repo.appendMessage(next.id, outcome.message);
  for (const input of outcome.inputs) {
    await uow.enqueueEffect(inputEffect(next, keyed(input, message)));
  }
  for (const event of outcome.events) uow.recordEvent(event);
  return message;
}

/** One read, then one re-decide on the stored request when the first write lost. */
const ATTEMPTS = 2;

type Attempt =
  Readonly<{ kind: "stale" }> | Readonly<{ kind: "done"; result: RequestResult<Committed> }>;

async function attemptUnit<F>(
  deps: RequestsServiceDeps,
  read: Request,
  facts: F,
  command: Command<F>,
) {
  return transact(deps.db, deps.clock, async (uow: RequestUnit): Promise<Attempt> => {
    const repo = unitRepo(deps, uow);
    const before = await repo.get(read.id);
    if (before === undefined || before.version !== read.version) return { kind: "stale" };
    const decision = command.decide(before, facts, factsOf(deps));
    if (!decision.ok) return { kind: "done", result: decision };
    const message = await writeOutcome(repo, uow, before, decision.value);
    const committed: Committed =
      message === undefined ? { outcome: decision.value } : { outcome: decision.value, message };
    return { kind: "done", result: ok(committed) };
  });
}

/**
 * Runs one command on a stored request: read and gather port facts outside any unit,
 * decide and save in one unit (re-read and re-decided once when the version moved),
 * publish after commit, then clear the draft. The Inputs are committed as outbox effects.
 */
export async function runCommand<F>(
  deps: RequestsServiceDeps,
  span: Span,
  id: RequestId,
  command: Command<F>,
): Promise<RequestResult<Committed>> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const read = await readRepo(deps).get(id);
    if (read === undefined) return notFound(id);
    span.setAttribute("project.id", read.projectId);
    const facts = await command.gather(read);
    if (!facts.ok) return facts;
    const { value, events } = await attemptUnit(deps, read, facts.value, command);
    if (value.kind === "stale") continue;
    await publishAfterCommit(deps.bus, events, deps.logger);
    if (value.result.ok && value.result.value.outcome.clearDraft) {
      await clearDraft(deps, value.result.value.outcome.request);
    }
    return value.result;
  }
  throw new Error(`request ${id} kept changing`);
}

import { ok, type ChangeId, type RequestId, type SessionId, type Span } from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import { transact } from "@livespec/store";
import { requireOpen } from "../domain/decision.ts";
import { requireNotShapingOwned } from "../domain/ownership.ts";
import { decideRevise, decideWithdraw, type Reviser } from "../domain/rounds.ts";
import type { Request, ThreadMessage } from "../domain/request.ts";
import { decideReply } from "../domain/thread.ts";
import type { NewRequestValid } from "../domain/validate-request.ts";
import { validateNewRequest } from "../validate/validate-request.ts";
import { admit } from "./admission.ts";
import { factsOf, readRepo, type RequestUnit, type RequestsServiceDeps } from "./deps.ts";
import { existingOrBlocked, insertInUnit } from "./insert.ts";
import { recipientOf } from "./recipient.ts";
import { noFacts, runCommand, type RequestResult } from "./run-command.ts";

async function insertNew(
  deps: RequestsServiceDeps,
  valid: NewRequestValid,
): Promise<RequestResult<Request>> {
  const { value, events } = await transact(deps.db, deps.clock, (uow: RequestUnit) =>
    insertInUnit(deps, uow, valid),
  );
  await publishAfterCommit(deps.bus, events, deps.logger);
  return value;
}

/** The kind a raw input names, if it names one. */
const rawKindOf = (raw: unknown): unknown =>
  typeof raw === "object" && raw !== null && "kind" in raw ? raw.kind : undefined;

/**
 * Refuses a Shaping review, then validates, checks the key and the gates of the origin, runs the port checks outside the unit,
 * then inserts.
 */
export async function open(
  deps: RequestsServiceDeps,
  span: Span,
  raw: unknown,
): Promise<RequestResult<Request>> {
  const owned = requireNotShapingOwned(rawKindOf(raw));
  if (!owned.ok) return owned;
  const valid = validateNewRequest(raw);
  if (!valid.ok) return valid;
  span.setAttribute("project.id", valid.value.projectId);
  const settled = await existingOrBlocked(readRepo(deps), valid.value);
  const result = settled ?? (await admitAndInsert(deps, valid.value));
  if (result.ok) span.setAttribute("request.id", result.value.id);
  return result;
}

async function admitAndInsert(deps: RequestsServiceDeps, valid: NewRequestValid) {
  const admitted = await admit(deps, valid);
  return admitted.ok ? insertNew(deps, valid) : admitted;
}

/** A revision keeps the request's kind, subject, origin and asker; only the content is new. */
function revisedInput(request: Request, content: unknown): unknown {
  return {
    projectId: request.projectId,
    kind: request.kind,
    subject: request.subject,
    origin: request.origin,
    ...(request.asker === undefined ? {} : { asker: request.asker }),
    content,
  };
}

/** The session that answers for the asker now; none for a closed request or one without an asker. */
async function askerHolderOf(
  deps: RequestsServiceDeps,
  request: Request,
): Promise<SessionId | undefined> {
  if (request.asker === undefined || request.state.stage !== "open") return undefined;
  return deps.askers.holderOf(request.asker);
}

export async function revise(
  deps: RequestsServiceDeps,
  span: Span,
  id: RequestId,
  content: unknown,
  by: Reviser,
): Promise<RequestResult<Request>> {
  const ran = await runCommand(deps, span, id, {
    gather: async (read) => {
      const owned = requireNotShapingOwned(read.kind);
      if (!owned.ok) return owned;
      const valid = validateNewRequest(revisedInput(read, content));
      if (!valid.ok) return valid;
      const asking = await askerHolderOf(deps, read);
      const precheck = decideRevise(read, valid.value, by, asking, factsOf(deps));
      if (!precheck.ok) return precheck;
      const admitted = await admit(deps, valid.value);
      if (!admitted.ok) return admitted;
      return ok({ valid: valid.value, holder: await askerHolderOf(deps, read) });
    },
    decide: (request, { valid, holder }, f) => decideRevise(request, valid, by, holder, f),
  });
  return ran.ok ? ok(ran.value.outcome.request) : ran;
}

export async function reply(
  deps: RequestsServiceDeps,
  span: Span,
  id: RequestId,
  sessionId: SessionId,
  text: string,
): Promise<RequestResult<ThreadMessage>> {
  const ran = await runCommand(deps, span, id, {
    gather: async (read) =>
      ok(read.state.stage === "open" ? await recipientOf(deps, read) : undefined),
    decide: (request, recipient, f) => decideReply(request, sessionId, text, recipient, f),
  });
  if (!ran.ok) return ran;
  const { message } = ran.value;
  if (message === undefined) throw new Error(`reply to ${id} stored no message`);
  return ok(message);
}

/** Withdraws every open request of the change; returns how many were withdrawn. */
export async function withdrawOpenOf(
  deps: RequestsServiceDeps,
  span: Span,
  changeId: ChangeId,
  reason: string,
): Promise<number> {
  let withdrawn = 0;
  for (const request of await readRepo(deps).openByChange(changeId)) {
    try {
      const ran = await runCommand(deps, span, request.id, {
        gather: noFacts,
        decide: (r, _facts, f) => decideWithdraw(r, reason, f),
      });
      if (ran.ok && ran.value.outcome.events.length > 0) withdrawn += 1;
    } catch {
      deps.logger.error("request not withdrawn", {
        requestId: request.id,
        code: "withdraw-failed",
      });
    }
  }
  return withdrawn;
}

/**
 * Withdraws one request. Refusal order: a Shaping review, then an answered or withdrawn request
 * as closed.
 */
export async function withdraw(
  deps: RequestsServiceDeps,
  span: Span,
  id: RequestId,
  reason: string,
): Promise<RequestResult<Request>> {
  const ran = await runCommand(deps, span, id, {
    gather: async (read) => requireNotShapingOwned(read.kind),
    decide: (r, _facts, f) => {
      const state = requireOpen(r);
      return state.ok ? decideWithdraw(r, reason, f) : state;
    },
  });
  return ran.ok ? ok(ran.value.outcome.request) : ran;
}

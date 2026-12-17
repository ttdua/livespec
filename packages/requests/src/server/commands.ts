import {
  domainError,
  err,
  ok,
  type ChangeId,
  type RequestId,
  type SessionId,
  type Span,
} from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import { transact } from "@livespec/store";
import { decideOpen } from "../domain/open.ts";
import { decideRevise, decideWithdraw, type Reviser } from "../domain/rounds.ts";
import { gateOrigin } from "../domain/findings.ts";
import type { Request, ThreadMessage } from "../domain/request.ts";
import { decideReply } from "../domain/thread.ts";
import type { NewRequestValid } from "../domain/validate-request.ts";
import { validateNewRequest } from "../validate/validate-request.ts";
import { admit } from "./admission.ts";
import { factsOf, readRepo, unitRepo, type RequestUnit, type RequestsServiceDeps } from "./deps.ts";
import type { RequestRepository } from "./ports.ts";
import { noFacts, runCommand, type RequestResult } from "./run-command.ts";

/** The open gate of the same kind and origin, if `valid` is a gate of a change. */
function openGateOf(
  repo: RequestRepository,
  valid: NewRequestValid,
): Promise<Request | undefined> | undefined {
  const origin = gateOrigin(valid);
  if (origin === undefined) return undefined;
  return repo.openGate(valid.kind, origin.changeId, origin.phaseId, origin.iteration);
}

/** Idempotency key first, then one open gate per kind and origin. */
async function existingOrBlocked(
  repo: RequestRepository,
  valid: NewRequestValid,
): Promise<RequestResult<Request> | undefined> {
  if (valid.key !== undefined) {
    const existing = await repo.byKey(valid.projectId, valid.key);
    if (existing !== undefined) return ok(existing);
  }
  const blocking = await openGateOf(repo, valid);
  if (blocking === undefined) return undefined;
  return err(
    domainError("gate-already-open", "a gate with that origin is open", {
      requestId: blocking.id,
    }),
  );
}

async function insertNew(
  deps: RequestsServiceDeps,
  valid: NewRequestValid,
): Promise<RequestResult<Request>> {
  const { value, events } = await transact(deps.db, deps.clock, async (uow: RequestUnit) => {
    const repo = unitRepo(deps, uow);
    const settled = await existingOrBlocked(repo, valid);
    if (settled !== undefined) return settled;
    const outcome = decideOpen(valid, deps.ids.next("request"), factsOf(deps));
    const [first] = outcome.rounds;
    if (first === undefined) throw new Error("an opened request has its first round");
    await repo.insert(outcome.request, first, valid.key);
    for (const event of outcome.events) uow.recordEvent(event);
    return ok(outcome.request);
  });
  await publishAfterCommit(deps.bus, events, deps.logger);
  return value;
}

/** Validates, checks key and open gate, runs the port checks outside the unit, then inserts. */
export async function open(
  deps: RequestsServiceDeps,
  span: Span,
  raw: unknown,
): Promise<RequestResult<Request>> {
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

export async function revise(
  deps: RequestsServiceDeps,
  span: Span,
  id: RequestId,
  content: unknown,
  by: Reviser,
): Promise<RequestResult<Request>> {
  const ran = await runCommand(deps, span, id, {
    gather: async (read) => {
      const valid = validateNewRequest(revisedInput(read, content));
      if (!valid.ok) return valid;
      // Closed and not-the-asker refuse before any port call.
      const precheck = decideRevise(read, valid.value, by, factsOf(deps));
      if (!precheck.ok) return precheck;
      const admitted = await admit(deps, valid.value);
      return admitted.ok ? ok(valid.value) : admitted;
    },
    decide: (request, valid, f) => decideRevise(request, valid, by, f),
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
    gather: noFacts,
    decide: (request, _facts, f) => decideReply(request, sessionId, text, f),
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

/** Withdraws one request; an answered or withdrawn request is refused as closed. */
export async function withdraw(
  deps: RequestsServiceDeps,
  span: Span,
  id: RequestId,
  reason: string,
): Promise<RequestResult<Request>> {
  const ran = await runCommand(deps, span, id, {
    gather: noFacts,
    decide: (r, _facts, f) =>
      r.state.stage === "open"
        ? decideWithdraw(r, reason, f)
        : err(domainError("request-closed", `request ${r.id} is closed`, { requestId: r.id })),
  });
  return ran.ok ? ok(ran.value.outcome.request) : ran;
}

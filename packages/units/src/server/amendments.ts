import {
  domainError,
  err,
  ok,
  type Async,
  type ChangeId,
  type RequestId,
  type Result,
  type SessionId,
} from "@livespec/contracts";
import { traced } from "@livespec/contracts/app";
import {
  checkAmendment,
  decideApplyAmendment,
  decideRequestAmendment,
  type AmendmentFacts,
  type AmendmentRequest,
  type ApplyFacts,
} from "../domain/amend.ts";
import { mergeTags } from "../domain/classification.ts";
import { noChange, refuse, type UnitsRefusal } from "../domain/decision.ts";
import type { Amendment, UnitsErrorCode } from "../domain/unit.ts";
import { parseAmendmentRequest } from "../validate/validate-amendment.ts";
import type { UnitsServiceDeps } from "./deps.ts";
import { lockIfMissed } from "./plan-commands.ts";
import { decided, plainDecision, runPlain, type UnitsState } from "./run-command.ts";
import { doneNamesIn, latestFinishSeq, statusesOf } from "./unit-statuses.ts";

export type AmendmentContext = { readonly sessionId?: SessionId };

type Gathered = { readonly f: AmendmentFacts; readonly key: string; readonly requestId: RequestId };

/** One key per unit name and amendment: the n-th amendment of a name is `…:<n>`. */
const amendmentKey = (changeId: ChangeId, state: UnitsState, unitName: string): string => {
  const seq = state.amendments.filter((a) => a.unitName === unitName).length + 1;
  return `amend:${changeId}:${unitName}:${seq}`;
};

/** Opens the amendment request (idempotent by key); a port refusal is `invalid-amendment`. */
async function openRequest(
  deps: UnitsServiceDeps,
  f: AmendmentFacts,
  r: AmendmentRequest,
  ctx: AmendmentContext & { readonly key: string },
): Promise<Result<RequestId, UnitsRefusal>> {
  if (!f.plan) return refuse("plan-not-locked", "the plan is not locked");
  // An add is about the change: the unit does not exist yet.
  const unitId = r.op === "add" ? undefined : f.units.find((u) => u.name === r.unitName)?.id;
  const opened = await deps.requests.openAmendment({
    projectId: f.plan.projectId,
    changeId: f.plan.changeId,
    unitName: r.unitName,
    op: r.op,
    reason: r.reason,
    key: ctx.key,
    ...(unitId === undefined ? {} : { unitId }),
    ...(ctx.sessionId === undefined ? {} : { sessionId: ctx.sessionId }),
  });
  if (opened.ok) return opened;
  return refuse("invalid-amendment", opened.error.message, {
    issues: [{ path: "", message: opened.error.message }],
  });
}

/** Facts, refusals, then the request: nothing opens for a refused amendment. */
async function gatherRequest(
  deps: UnitsServiceDeps,
  changeId: ChangeId,
  r: AmendmentRequest,
  ctx: AmendmentContext,
  state: UnitsState,
): Promise<Result<Gathered, UnitsRefusal>> {
  const f: AmendmentFacts = {
    change: await deps.changes.get(changeId),
    plan: state.plan,
    units: state.units,
    amendments: state.amendments,
    doneNames: doneNamesIn(state.units, await statusesOf(deps, changeId, state)),
    spec: await deps.spec.of(changeId),
  };
  const checked = checkAmendment(f, r);
  if (!checked.ok) return checked;
  const key = amendmentKey(changeId, state, r.unitName);
  const requestId = await openRequest(deps, f, r, { ...ctx, key });
  return requestId.ok ? ok({ f, key, requestId: requestId.value }) : requestId;
}

/**
 * Opens one amendment request and stores the amendment pending; a missed lock is taken first.
 * The amendment id is its request key.
 */
export async function requestAmendment(
  deps: UnitsServiceDeps,
  changeId: ChangeId,
  raw: unknown,
  ctx: AmendmentContext,
): Async<Amendment, UnitsErrorCode> {
  const parsed = parseAmendmentRequest(raw);
  if (!parsed.ok) {
    const issues = parsed.error;
    return traced(deps.tracer, "units.requestAmendment", { "change.id": changeId }, async () =>
      err(domainError("invalid-amendment", "the amendment is invalid", { issues })),
    );
  }
  await lockIfMissed(deps, changeId);
  const r = parsed.value;
  // A retried gather opens again: only the last opened request id is warned about.
  let opened: RequestId | undefined;
  const committed = await runPlain(deps, changeId, {
    name: "requestAmendment",
    gather: async (state) => {
      const g = await gatherRequest(deps, changeId, r, ctx, state);
      if (g.ok) opened = g.value.requestId;
      return g;
    },
    decide: (state, g) => {
      const decision = decideRequestAmendment(
        { ...g.f, plan: state.plan, units: state.units, amendments: state.amendments },
        r,
        { amendmentId: g.key, requestId: g.requestId },
      );
      return decided(decision, (d) => {
        const amendment = d.amendments[0];
        if (!amendment) throw new Error("an amendment decision stored no amendment");
        return amendment;
      });
    },
  });
  if (!committed.ok && opened !== undefined) {
    // The request was opened while gathering; a refusal after that leaves it without an
    // amendment. Logged here, once, because a lost plan version decides the command twice.
    deps.logger.warn("units amendment request orphaned", {
      changeId,
      requestId: opened,
      code: "amendment-request-orphaned",
    });
  }
  return committed.ok ? ok(committed.value.value) : committed;
}

export type AmendmentAnswer = "approve" | "reject" | "withdrawn";

/** What an approved amendment needs besides the state: digest, new id, advice, restart. */
async function gatherApply(
  deps: UnitsServiceDeps,
  amendment: Amendment,
  state: UnitsState,
): Promise<Omit<ApplyFacts, "plan" | "units">> {
  const { changeId } = amendment;
  const statuses = await statusesOf(deps, changeId, state);
  const doneNames = doneNamesIn(state.units, statuses);
  const { known } = await deps.spec.of(changeId);
  const base = { doneNames, known };
  const { contract } = amendment;
  if (amendment.op === "drop" || !contract) return base;
  const digest = deps.digest(contract);
  if (amendment.op === "edit") {
    const unit = state.units.find((u) => u.name === amendment.unitName);
    const stuck = unit !== undefined && statuses.get(unit.id)?.status === "stuck";
    return { ...base, digest, ...(stuck ? { restartFrom: latestFinishSeq(state, unit.id) } : {}) };
  }
  const plan = state.plan;
  const newId = deps.ids.next("unit");
  if (!plan) return { ...base, digest, newId };
  const difficulty = amendment.difficulty ?? "medium";
  const advised = await deps.advisor.decide({
    projectId: plan.projectId,
    changeId,
    unitId: newId,
    difficulty,
    tags: mergeTags([], contract.files),
    unitCount: state.units.filter((u) => !u.dropped).length + 1,
  });
  return { ...base, digest, newId, advised };
}

const pendingIn = (state: UnitsState, id: string): Amendment | undefined =>
  state.amendments.find((a) => a.id === id && a.state === "pending");

const NOTHING_KNOWN = { doneNames: new Set<string>(), known: new Map() } as const;

/** Applies a pending amendment on `approve`; any other answer or a withdrawal rejects it. */
export async function answerAmendment(
  deps: UnitsServiceDeps,
  amendment: Pick<Amendment, "id" | "changeId">,
  answer: AmendmentAnswer,
): Promise<void> {
  const amendmentId = amendment.id;
  await runPlain(deps, amendment.changeId, {
    name: "answerAmendment",
    gather: async (state) => {
      const pending = pendingIn(state, amendmentId);
      return ok(
        pending && answer === "approve" ? await gatherApply(deps, pending, state) : undefined,
      );
    },
    decide: (state, facts) => {
      const pending = pendingIn(state, amendmentId);
      // Answered already, or approved after the gather saw it answered: nothing to do.
      if (!pending || (answer === "approve" && !facts)) return plainDecision(noChange());
      const f: ApplyFacts = { plan: state.plan, units: state.units, ...(facts ?? NOTHING_KNOWN) };
      return plainDecision(decideApplyAmendment(pending, answer, f));
    },
  });
}

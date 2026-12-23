import {
  domainError,
  err,
  ok,
  type Async,
  type ChangeId,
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
import { noChange, refuse } from "../domain/decision.ts";
import type { Amendment, UnitsErrorCode } from "../domain/unit.ts";
import { parseAmendmentRequest } from "../validate/validate-amendment.ts";
import type { UnitsServiceDeps } from "./deps.ts";
import { lockIfMissed } from "./plan-commands.ts";
import type { UnitRequestOpener } from "./ports.ts";
import { decided, plainDecision, runPlain, type Decision, type UnitsState } from "./run-command.ts";
import { doneNamesIn, latestFinishSeq, statusesOf } from "./unit-statuses.ts";

export type AmendmentContext = { readonly sessionId?: SessionId };

/** What an amendment request reads outside any unit of work. */
type ForeignFacts = Pick<AmendmentFacts, "change" | "doneNames" | "spec">;

/** One key per unit name and amendment: the n-th amendment of a name is `…:<n>`. */
const amendmentKey = (changeId: ChangeId, state: UnitsState, unitName: string): string => {
  const seq = state.amendments.filter((a) => a.unitName === unitName).length + 1;
  return `amend:${changeId}:${unitName}:${seq}`;
};

async function gatherFacts(
  deps: UnitsServiceDeps,
  changeId: ChangeId,
  state: UnitsState,
): Promise<ForeignFacts> {
  return {
    change: await deps.changes.get(changeId),
    doneNames: doneNamesIn(state.units, await statusesOf(deps, changeId, state)),
    spec: await deps.spec.of(changeId),
  };
}

type Ask = {
  readonly r: AmendmentRequest;
  readonly sessionId: SessionId | undefined;
};

/**
 * Checks the amendment on the reloaded state, then opens its request and decides the pending
 * amendment: a refused one opens nothing. A refusal of the opener is `invalid-amendment`.
 */
async function openAndDecide(
  open: UnitRequestOpener,
  state: UnitsState,
  foreign: ForeignFacts,
  { r, sessionId }: Ask,
): Promise<Decision<Amendment>> {
  const { plan, units, amendments } = state;
  const f: AmendmentFacts = { ...foreign, plan, units, amendments };
  const checked = checkAmendment(f, r);
  if (!checked.ok) return checked;
  if (!plan) return refuse("plan-not-locked", "the plan is not locked");
  const key = amendmentKey(plan.changeId, state, r.unitName);
  // An add is about the change: the unit does not exist yet.
  const unitId = r.op === "add" ? undefined : units.find((u) => u.name === r.unitName)?.id;
  const opened = await open.openAmendment({
    projectId: plan.projectId,
    changeId: plan.changeId,
    unitName: r.unitName,
    op: r.op,
    reason: r.reason,
    key,
    planVersion: plan.version + 1,
    ...(unitId === undefined ? {} : { unitId }),
    ...(sessionId === undefined ? {} : { sessionId }),
  });
  if (!opened.ok) {
    const { message } = opened.error;
    return refuse("invalid-amendment", message, { issues: [{ path: "", message }] });
  }
  const ids = { amendmentId: key, requestId: opened.value };
  return decided(decideRequestAmendment(f, r, ids), (d) => {
    const amendment = d.amendments[0];
    if (!amendment) throw new Error("an amendment decision stored no amendment");
    return amendment;
  });
}

/**
 * Opens one amendment request and stores the amendment pending in one transaction; a missed lock
 * is taken first. The amendment id is its request key.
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
  const asked: Ask = { r: parsed.value, sessionId: ctx.sessionId };
  const committed = await runPlain(deps, changeId, {
    name: "requestAmendment",
    gather: async (state) => ok(await gatherFacts(deps, changeId, state)),
    decide: (state, foreign, open) => openAndDecide(open, state, foreign, asked),
  });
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

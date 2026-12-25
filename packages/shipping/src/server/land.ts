import {
  landingNotChecked,
  mainCloneFailed,
  misfitProblem,
  recordRefused,
  sameProblem,
} from "../domain/problems.ts";
import type { ShipProblem, ShippedPull, Shipment } from "../domain/shipment.ts";
import { unrecorded } from "../domain/transitions.ts";
import type { ShippingDeps } from "./deps.ts";
import { reload, saveOrReload, saveProblem } from "./write.ts";

type Landing = Pick<Shipment, "changeId" | "projectId"> &
  Readonly<{ pull: ShippedPull; mergeSha: string }>;

/** `later` can pass at a repeat without a new decision; `refused` cannot be recorded as it is. */
type Outcome =
  | Readonly<{ kind: "fits" }>
  | Readonly<{ kind: "recorded" }>
  | Readonly<{ kind: "later"; problem: ShipProblem }>
  | Readonly<{ kind: "refused"; problem: ShipProblem }>;

const FITS: Outcome = { kind: "fits" };
const later = (problem: ShipProblem): Outcome => ({ kind: "later", problem });
const refused = (problem: ShipProblem): Outcome => ({ kind: "refused", problem });

/** Whether the merged pull request is the work of the change, from stored data and the branch. */
async function fitsChange(deps: ShippingDeps, s: Landing): Promise<Outcome> {
  const change = await deps.changes.get(s.changeId);
  if (change?.phase?.kind !== "ship") return refused(misfitProblem("not-in-ship-phase"));
  const target = await deps.forge.forProject(s.projectId);
  if (!target.ok) return later(landingNotChecked(target.error.code));
  if (s.pull.base !== target.value.base) return refused(misfitProblem("base-changed"));
  const head = await deps.repo.head(s.changeId);
  if (!head.ok && head.error.code !== "not-found") {
    return later(landingNotChecked(head.error.code));
  }
  const isHead = head.ok && head.value === s.pull.headSha;
  return isHead ? FITS : refused(misfitProblem("head-moved"));
}

async function reachesMainClone(deps: ShippingDeps, s: Landing): Promise<Outcome> {
  const main = await deps.repo.updateMain(s.changeId, s.mergeSha);
  if (!main.ok) return later(mainCloneFailed(main.error.code));
  return main.value.contains ? FITS : refused(misfitProblem("merge-commit-missing"));
}

async function record(deps: ShippingDeps, s: Landing): Promise<Outcome> {
  const done = await deps.changes.recordMerge(s.changeId, s.mergeSha);
  if (done.ok) return { kind: "recorded" };
  const issues = await deps.changes.mergeIssues(s.changeId);
  return refused(recordRefused(done.error.code, issues.ok ? issues.value : []));
}

async function firstOutcome(deps: ShippingDeps, s: Landing): Promise<Outcome> {
  for (const step of [fitsChange, reachesMainClone]) {
    const outcome = await step(deps, s);
    if (outcome.kind !== "fits") return outcome;
  }
  return record(deps, s);
}

/**
 * Records the change of a `landing` or `unrecorded` shipment merged, once the main clone contains
 * the merge commit; any other shipment is returned as it is. Answers the stored shipment. Call it
 * inside the queue of the change.
 */
export async function land(deps: ShippingDeps, s: Shipment): Promise<Shipment> {
  if (s.stage !== "landing" && s.stage !== "unrecorded") return s;
  const outcome = await firstOutcome(deps, s);
  if (outcome.kind === "fits" || outcome.kind === "recorded") return reload(deps, s.changeId);
  const { kind, problem } = outcome;
  if (kind === "later") return s.stage === "landing" ? saveProblem(deps, s, problem) : s;
  if (s.stage === "unrecorded" && sameProblem(s.problem, problem)) return s;
  const { step, code } = problem;
  deps.logger.warn("merge not recorded", { changeId: s.changeId, step, code });
  return (await saveOrReload(deps, s, unrecorded(s, problem))).shipment;
}

/** `land` for a shipment just stored from a read; one whose merge commit is unseen stays as it is. */
export const landRead = async (deps: ShippingDeps, s: Shipment): Promise<Shipment> =>
  s.stage === "landing" ? land(deps, s) : s;

/**
 * Lands an `unrecorded` shipment again, only while its change is in `ship` with an approved Ship
 * gate and the branch head is the merged head; otherwise the shipment stays as it is.
 */
export async function landAgain(deps: ShippingDeps, s: Shipment): Promise<Shipment> {
  if (s.stage !== "unrecorded") return s;
  const phase = (await deps.changes.get(s.changeId))?.phase;
  if (phase?.kind !== "ship") return s;
  if ((await deps.gates.approved(s.changeId, phase.id, phase.iteration)) === undefined) return s;
  const head = await deps.repo.head(s.changeId);
  return head.ok && head.value === s.pull.headSha ? land(deps, s) : s;
}
